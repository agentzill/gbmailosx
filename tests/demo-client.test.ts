import { describe, expect, it } from "vitest";
import { DemoClient } from "../src/client/demo";
import { fuzzy, snoozePresets } from "../src/palette-utils";

describe("DemoClient", () => {
  it("sends into Sent and clears the reply draft", async () => {
    const c = new DemoClient();
    const d = await c.bootstrap(null);
    const r = await c.send(d, {
      from: "you@example.com", to: [{ name: "", email: "alex@example.com" }], cc: [], bcc: [], subject: "Re: Dinner Saturday?", body: "See you there",
      attachments: [], replyToId: null, replyToMessageId: null, threadId: "thr_dinner", draftThreadId: null, mode: "reply", displayName: "You",
    });
    const t = r.data.threads.find((x) => x.id === "thr_dinner")!;
    expect(t.messages.at(-1)!.body).toBe("See you there");
    expect(t.messages.at(-1)!.direction).toBe("outbound");
  });

  it("toggles labels", async () => {
    const c = new DemoClient();
    const d = await c.bootstrap(null);
    const on = await c.setLabel(d, "design", ["thr_ci"]);
    expect(on.threads.find((t) => t.id === "thr_ci")!.labels).toContain("design");
    const off = await c.setLabel(on, "design", ["thr_ci"]);
    expect(off.threads.find((t) => t.id === "thr_ci")!.labels).not.toContain("design");
  });

  it("saves new drafts as their own thread", async () => {
    const c = new DemoClient();
    const d = await c.bootstrap(null);
    const n = await c.saveDraft(d, { mode: "new", replyToId: null, from: "you@example.com", to: "", cc: "", bcc: "", subject: "Idea", body: "…", updatedAt: new Date().toISOString(), attachments: [] }, null);
    expect(n.threads[0].draft?.subject).toBe("Idea");
  });
});

describe("palette helpers", () => {
  it("fuzzy ranks substrings over subsequences", () => {
    expect(fuzzy("toggle light / dark", "dark")).toBeGreaterThan(fuzzy("toggle light / dark", "tld"));
    expect(fuzzy("archive", "zzz")).toBe(0);
  });

  it("snooze presets are in the future and ordered", () => {
    const now = new Date("2026-06-03T10:00:00");
    const p = snoozePresets(now);
    expect(p).toHaveLength(3);
    expect(p.every((x) => x.at > now.getTime())).toBe(true);
    expect(p[0].at < p[1].at && p[1].at < p[2].at).toBe(true);
  });
});
