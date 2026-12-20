import { describe, expect, it } from "vitest";
import { DemoClient } from "../src/client/demo";
import { demoMailbox } from "../src/demo";
import { detectNew, seedSeen, summarize, unreadBadge } from "../src/notify";
import type { MailData, Message, Thread } from "../src/types";

const NOW = Date.parse("2026-06-01T12:00:00Z");

const msg = (id: string, email: string, direction: Message["direction"] = "inbound"): Message => ({
  id, messageId: null, inReplyTo: null, references: [], deliveredTo: null, account: "primary",
  from: { name: email.split("@")[0], email }, to: [{ name: "You", email: "you@example.com" }], cc: [], bcc: [],
  subject: "About " + id, body: "Hello there\n> quoted", date: new Date(NOW).toISOString(), attachments: [], direction,
});
const thread = (id: string, messages: Message[], extra: Partial<Thread> = {}): Thread => ({
  id, subject: id, category: "primary", location: "inbox", labels: [], plusTag: null, starred: false, important: false,
  unread: true, muted: false, snoozeUntil: null, messages, draft: null, ...extra,
});
const box = (threads: Thread[]): MailData => ({ ...demoMailbox(NOW), threads });

describe("notification pipeline", () => {
  it("initial bootstrap seeds without notifying", () => {
    const d = demoMailbox(NOW);
    const seen = seedSeen(d);
    expect(seen.size).toBeGreaterThan(5);
    expect(detectNew(d, seen, "inbox", NOW)).toEqual([]);
  });

  it("a new inbound message notifies with sender, subject, snippet and thread", () => {
    const seen = seedSeen(box([]));
    const d = box([thread("t1", [msg("m1", "maya@acme.test")])]);
    const n = detectNew(d, seen, "inbox", NOW);
    expect(n).toEqual([{ threadId: "t1", messageId: "m1", fromName: "maya", fromEmail: "maya@acme.test", subject: "About m1", snippet: "Hello there" }]);
    expect(detectNew(d, seen, "inbox", NOW)).toEqual([]);
  });

  it("stays quiet for sent, muted, snoozed, trash, spam and out-of-scope mail", () => {
    const seen = new Set<string>();
    const d = box([
      thread("muted", [msg("a", "x@example.com")], { muted: true }),
      thread("snoozed", [msg("b", "x@example.com")], { snoozeUntil: new Date(NOW + 3600_000).toISOString() }),
      thread("trash", [msg("c", "x@example.com")], { location: "trash" }),
      thread("spam", [msg("d", "x@example.com")], { location: "spam" }),
      thread("promo", [msg("e", "x@example.com")], { category: "promotions" }),
      thread("sent", [msg("f", "you@example.com", null), msg("g", "x@example.com", "outbound")]),
    ]);
    expect(detectNew(d, seen, "primary", NOW)).toEqual([]);
    expect(seen.has("e")).toBe(true);
    expect(detectNew(box([thread("promo", [msg("e2", "x@example.com")], { category: "promotions" })]), new Set(), "inbox", NOW)).toHaveLength(1);
  });

  it("batches several arrivals and counts the dock badge", () => {
    const d = box([
      thread("t1", [msg("m1", "alex@example.com"), msg("m2", "alex@example.com")]),
      thread("t2", [msg("m3", "maya@acme.test")]),
      thread("t3", [msg("m4", "sam@northwind.example")], { unread: false }),
    ]);
    const n = detectNew(d, new Set(), "inbox", NOW);
    expect(n).toHaveLength(4);
    expect(summarize(n)).toEqual({ title: "4 new messages", body: "From alex, maya and 1 more" });
    expect(summarize(n.slice(0, 1))?.title).toBe("alex");
    expect(summarize([])).toBeNull();
    expect(unreadBadge(d, NOW)).toBe(2);
  });

  it("Demo Mode: a simulated email lands instantly and triggers a notice", async () => {
    const c = new DemoClient();
    const d0 = await c.bootstrap(null);
    const seen = seedSeen(d0);
    const before = unreadBadge(d0);
    const d1 = c.receive(d0);
    const n = detectNew(d1, seen, "inbox");
    expect(n).toHaveLength(1);
    expect(d1.threads[0].id).toBe(n[0].threadId);
    expect(d1.threads[0].unread).toBe(true);
    expect(unreadBadge(d1)).toBe(before + 1);
    expect(n[0].fromEmail).toMatch(/@(example\.(com|org|net)|[a-z]+\.(test|example))$/);
    const d2 = c.receive(d1);
    expect(detectNew(d2, seen, "inbox")[0].messageId).not.toBe(n[0].messageId);
  });
});
