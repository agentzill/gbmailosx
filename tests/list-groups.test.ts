import { describe, expect, it } from "vitest";
import { buildListLayout, groupFor, stickySection, visibleRange, GROUP_HEADER_HEIGHT } from "../src/list-groups";
import type { Thread } from "../src/types";

const NOW = new Date(2026, 11, 29, 9, 0, 0);

function thread(id: string, date: Date): Thread {
  return {
    id,
    subject: id,
    messages: [{ id: id + "-m", threadId: id, from: { name: "A", email: "a@example.com" }, to: [], cc: [], bcc: [], subject: id, body: "", date: date.toISOString(), attachments: [], direction: "inbound" }],
    labels: [],
    unread: false,
    starred: false,
    location: "inbox",
  } as unknown as Thread;
}

describe("groupFor", () => {
  it("splits timestamps into today, yesterday and earlier by local calendar day", () => {
    expect(groupFor(new Date(2026, 11, 29, 0, 5).getTime(), NOW)).toBe("today");
    expect(groupFor(new Date(2026, 11, 29, 23, 59).getTime(), NOW)).toBe("today");
    expect(groupFor(new Date(2026, 11, 28, 23, 59).getTime(), NOW)).toBe("yesterday");
    expect(groupFor(new Date(2026, 11, 28, 0, 0).getTime(), NOW)).toBe("yesterday");
    expect(groupFor(new Date(2026, 11, 27, 23, 59).getTime(), NOW)).toBe("earlier");
    expect(groupFor(new Date(2026, 10, 1).getTime(), NOW)).toBe("earlier");
  });

  it("treats missing dates as earlier", () => {
    expect(groupFor(0, NOW)).toBe("earlier");
    expect(groupFor(NaN, NOW)).toBe("earlier");
  });

  it("handles yesterday across a month boundary", () => {
    const jan1 = new Date(2027, 0, 1, 8, 0);
    expect(groupFor(new Date(2026, 11, 31, 22, 0).getTime(), jan1)).toBe("yesterday");
    expect(groupFor(new Date(2026, 11, 30, 22, 0).getTime(), jan1)).toBe("earlier");
  });
});

describe("buildListLayout", () => {
  const rows = [
    thread("a", new Date(2026, 11, 29, 8, 0)),
    thread("b", new Date(2026, 11, 29, 3, 0)),
    thread("c", new Date(2026, 11, 28, 20, 0)),
    thread("d", new Date(2026, 11, 20, 9, 0)),
  ];

  it("inserts a header before each section and offsets rows by the headers above them", () => {
    const l = buildListLayout(rows, 78, NOW);
    expect(l.grouped).toBe(true);
    expect(l.items.map((i) => (i.kind === "header" ? i.label : i.index))).toEqual(["Today", 0, 1, "Yesterday", 2, "Earlier", 3]);
    expect(l.rowTops).toEqual([GROUP_HEADER_HEIGHT, GROUP_HEADER_HEIGHT + 78, 2 * GROUP_HEADER_HEIGHT + 2 * 78, 3 * GROUP_HEADER_HEIGHT + 3 * 78]);
    expect(l.totalHeight).toBe(3 * GROUP_HEADER_HEIGHT + 4 * 78);
  });

  it("adds no headers when every row is in the same section", () => {
    const l = buildListLayout(rows.slice(0, 2), 58, NOW);
    expect(l.grouped).toBe(false);
    expect(l.items.every((i) => i.kind === "row")).toBe(true);
    expect(l.rowTops).toEqual([0, 58]);
    expect(l.totalHeight).toBe(116);
  });

  it("handles an empty list", () => {
    const l = buildListLayout([], 78, NOW);
    expect(l.items).toEqual([]);
    expect(l.totalHeight).toBe(0);
    expect(stickySection(l, 0)).toBeNull();
  });

  it("finds the items inside a vertical window", () => {
    const l = buildListLayout(rows, 78, NOW);
    const { start, end } = visibleRange(l, 0, 100);
    expect(start).toBe(0);
    expect(end).toBeGreaterThanOrEqual(2);
    const later = visibleRange(l, l.rowTops[3], l.rowTops[3] + 10);
    expect(l.items[later.start].top).toBeLessThanOrEqual(l.rowTops[3]);
  });
});

describe("stickySection", () => {
  const rows = [
    thread("a", new Date(2026, 11, 29, 8, 0)),
    thread("b", new Date(2026, 11, 28, 20, 0)),
    thread("c", new Date(2026, 11, 20, 9, 0)),
  ];
  const l = buildListLayout(rows, 78, NOW);

  it("shows the section at the top of the viewport", () => {
    expect(stickySection(l, 0)?.label).toBe("Today");
    expect(stickySection(l, l.rowTops[1])?.label).toBe("Yesterday");
    expect(stickySection(l, l.totalHeight)?.label).toBe("Earlier");
  });

  it("pushes the sticky header up as the next section header arrives", () => {
    const yesterdayHeader = l.items.find((i) => i.kind === "header" && i.label === "Yesterday")!;
    expect(stickySection(l, yesterdayHeader.top - GROUP_HEADER_HEIGHT)?.shift).toBe(0);
    const half = stickySection(l, yesterdayHeader.top - GROUP_HEADER_HEIGHT / 2)!;
    expect(half.label).toBe("Today");
    expect(half.shift).toBe(-GROUP_HEADER_HEIGHT / 2);
  });
});
