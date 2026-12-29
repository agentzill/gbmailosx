import { lastDate } from "./mail";
import type { Thread } from "./types";

/** Date sections for the message list, in display order. */
export type GroupKey = "today" | "yesterday" | "earlier";

export const GROUP_LABELS: Record<GroupKey, string> = { today: "Today", yesterday: "Yesterday", earlier: "Earlier" };

export const GROUP_HEADER_HEIGHT = 30;

/** Which section a timestamp belongs to, using local calendar days (DST-safe). */
export function groupFor(ts: number, now: Date = new Date()): GroupKey {
  if (!Number.isFinite(ts) || ts <= 0) return "earlier";
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  if (ts >= startToday) return "today";
  if (ts >= startYesterday) return "yesterday";
  return "earlier";
}

export type ListItem =
  | { kind: "header"; key: GroupKey; label: string; top: number; height: number }
  | { kind: "row"; index: number; top: number; height: number };

export type ListLayout = {
  items: ListItem[];
  /** Top offset of each row, indexed like the input rows. */
  rowTops: number[];
  totalHeight: number;
  grouped: boolean;
};

/**
 * Lay out rows (already sorted newest first) with a header before each date
 * section. Headers are only added when the rows span more than one section,
 * so a single-day list stays uncluttered.
 */
export function buildListLayout(rows: Thread[], rowHeight: number, now: Date = new Date(), headerHeight = GROUP_HEADER_HEIGHT): ListLayout {
  const keys = rows.map((t) => groupFor(lastDate(t), now));
  const grouped = new Set(keys).size > 1;
  const items: ListItem[] = [];
  const rowTops: number[] = [];
  let top = 0;
  let prev: GroupKey | null = null;
  rows.forEach((_, index) => {
    const key = keys[index];
    if (grouped && key !== prev) {
      items.push({ kind: "header", key, label: GROUP_LABELS[key], top, height: headerHeight });
      top += headerHeight;
    }
    prev = key;
    items.push({ kind: "row", index, top, height: rowHeight });
    rowTops.push(top);
    top += rowHeight;
  });
  return { items, rowTops, totalHeight: top, grouped };
}

/** Index range [start, end) of layout items intersecting the vertical window [from, to]. */
export function visibleRange(layout: ListLayout, from: number, to: number): { start: number; end: number } {
  const items = layout.items;
  let start = 0;
  while (start < items.length && items[start].top + items[start].height < from) start++;
  let end = start;
  while (end < items.length && items[end].top <= to) end++;
  return { start, end };
}

/**
 * Sticky section header state for a scroll offset: the label of the section at
 * the top of the viewport, plus a negative shift (px) when the next section's
 * header is pushing the sticky one out of the way. Null when not grouped.
 */
export function stickySection(layout: ListLayout, scrollTop: number, headerHeight = GROUP_HEADER_HEIGHT): { key: GroupKey; label: string; shift: number } | null {
  if (!layout.grouped) return null;
  const headers = layout.items.filter((it): it is Extract<ListItem, { kind: "header" }> => it.kind === "header");
  if (!headers.length) return null;
  let idx = 0;
  for (let i = 0; i < headers.length; i++) if (headers[i].top <= scrollTop + 0.5) idx = i;
  const next = headers[idx + 1];
  let shift = 0;
  if (next) {
    const gap = next.top - scrollTop;
    if (gap < headerHeight) shift = gap - headerHeight;
  }
  return { key: headers[idx].key, label: headers[idx].label, shift };
}
