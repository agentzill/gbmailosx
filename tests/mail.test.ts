import { describe, expect, it } from "vitest";
import { demoMailbox } from "../src/demo";
import { act, counts, formatTime, initials, isEmail, list, matches, parseAddresses, snippet } from "../src/mail";

const NOW = Date.parse("2026-06-01T12:00:00Z");

describe("folders", () => {
  const data = demoMailbox(NOW);

  it("inbox excludes archive, spam and trash, newest first", () => {
    const inbox = list(data, "inbox", "", NOW);
    expect(inbox.length).toBeGreaterThan(5);
    expect(inbox.every((t) => t.location === "inbox")).toBe(true);
    const dates = inbox.map((t) => Date.parse(t.messages.at(-1)!.date));
    expect([...dates].sort((a, b) => b - a)).toEqual(dates);
  });

  it("sent contains threads with outbound mail", () => {
    const sent = list(data, "sent", "", NOW);
    expect(sent.map((t) => t.id)).toContain("thr_dinner");
  });

  it("labels and plus-tags filter", () => {
    expect(list(data, "label:work", "", NOW).every((t) => t.labels.includes("work"))).toBe(true);
    expect(list(data, "plus:billing", "", NOW).every((t) => t.plusTag === "billing")).toBe(true);
  });

  it("counts unread inbox", () => {
    const c = counts(data, NOW);
    expect(c.inbox).toBe(data.threads.filter((t) => t.location === "inbox" && t.unread).length);
  });

  it("snoozed threads leave the inbox", () => {
    const d = { ...data, threads: data.threads.map((t) => (t.id === "thr_launch" ? { ...t, snoozeUntil: new Date(NOW + 3600_000).toISOString() } : t)) };
    expect(list(d, "inbox", "", NOW).some((t) => t.id === "thr_launch")).toBe(false);
    expect(list(d, "snoozed", "", NOW).map((t) => t.id)).toEqual(["thr_launch"]);
  });
});

describe("actions", () => {
  it("archive / trash / star are pure", () => {
    const data = demoMailbox(NOW);
    const a = act(data, "archive", ["thr_launch"]);
    expect(a.threads.find((t) => t.id === "thr_launch")!.location).toBe("archive");
    expect(data.threads.find((t) => t.id === "thr_launch")!.location).toBe("inbox");
    expect(act(data, "trash", ["thr_design"]).threads.find((t) => t.id === "thr_design")!.location).toBe("trash");
    const s = act(data, "star", ["thr_design"]).threads.find((t) => t.id === "thr_design")!;
    expect(s.starred).toBe(true);
  });

  it("archive leaves spam alone", () => {
    const data = demoMailbox(NOW);
    expect(act(data, "archive", ["thr_spam"]).threads.find((t) => t.id === "thr_spam")!.location).toBe("spam");
  });
});

describe("search", () => {
  const t = demoMailbox(NOW).threads.find((x) => x.id === "thr_launch")!;
  it("supports operators and words", () => {
    expect(matches(t, "from:maya")).toBe(true);
    expect(matches(t, "from:alex")).toBe(false);
    expect(matches(t, "is:unread has:attachment")).toBe(true);
    expect(matches(t, "rollback")).toBe(true);
    expect(matches(t, "subject:launch thursday")).toBe(true);
    expect(matches(t, "nonexistentword")).toBe(false);
  });
});

describe("helpers", () => {
  it("parses address lists", () => {
    expect(parseAddresses('Maya Chen <maya@acme.test>, alex@example.com')).toEqual([
      { name: "Maya Chen", email: "maya@acme.test" },
      { name: "", email: "alex@example.com" },
    ]);
    expect(isEmail("alex@example.com")).toBe(true);
    expect(isEmail("not an email")).toBe(false);
  });

  it("initials, snippet, time", () => {
    expect(initials({ name: "Maya Chen", email: "" })).toBe("MC");
    expect(initials({ name: "", email: "builds@ci.example" })).toBe("B");
    const m = demoMailbox(NOW).threads[0].messages[0];
    expect(snippet({ ...m, body: "a\n\n> quoted\nb" })).toBe("a b");
    expect(formatTime("garbage")).toBe("");
  });
});

describe("demo data", () => {
  it("only uses reserved example domains", () => {
    const d = demoMailbox(NOW);
    const emails = d.threads.flatMap((t) => t.messages.flatMap((m) => [m.from.email, ...m.to.map((a) => a.email)]));
    for (const e of emails) expect(e).toMatch(/@([a-z0-9-]+\.)*(example(\.(com|org|net))?|test|invalid)$/);
  });
});
