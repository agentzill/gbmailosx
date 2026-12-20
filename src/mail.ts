import type { ActKind, Address, FolderId, MailData, Message, Thread } from "./types";

export const SYSTEM_FOLDERS: { id: FolderId; name: string; icon: string }[] = [
  { id: "inbox", name: "Inbox", icon: "inbox" },
  { id: "starred", name: "Starred", icon: "star" },
  { id: "snoozed", name: "Snoozed", icon: "clock" },
  { id: "sent", name: "Sent", icon: "send" },
  { id: "drafts", name: "Drafts", icon: "file" },
  { id: "archive", name: "Archive", icon: "archive" },
  { id: "spam", name: "Spam", icon: "alert" },
  { id: "trash", name: "Trash", icon: "trash" },
];

export const last = (t: Thread): Message | undefined => t.messages[t.messages.length - 1];

export function lastDate(t: Thread): number {
  const m = last(t);
  const d = m ? Date.parse(m.date) : NaN;
  return Number.isFinite(d) ? d : Date.parse(t.draft?.updatedAt ?? "") || 0;
}

export const isSnoozed = (t: Thread, now = Date.now()): boolean =>
  !!t.snoozeUntil && Date.parse(t.snoozeUntil) > now;

export const isOutbound = (m: Message, mine: Set<string>): boolean =>
  m.direction === "outbound" || (m.direction == null && mine.has(m.from.email.toLowerCase()));

export function mineSet(data: MailData): Set<string> {
  const s = new Set<string>();
  for (const a of data.aliases) s.add(a.email.toLowerCase());
  if (data.settings.defaultFrom) s.add(data.settings.defaultFrom.toLowerCase());
  return s;
}

export function inFolder(t: Thread, f: FolderId, mine: Set<string>, now = Date.now()): boolean {
  if (f.startsWith("label:")) return t.labels.includes(f.slice(6)) && t.location !== "trash" && t.location !== "spam";
  if (f.startsWith("plus:")) return t.plusTag === f.slice(5) && t.location !== "trash" && t.location !== "spam";
  switch (f) {
    case "inbox": return t.location === "inbox" && !isSnoozed(t, now) && t.messages.length > 0 && !t.doneAt;
    case "starred": return t.starred && t.location !== "trash";
    case "snoozed": return isSnoozed(t, now) && t.location !== "trash";
    case "sent": return t.location !== "trash" && t.messages.some((m) => isOutbound(m, mine));
    case "drafts": return !!t.draft;
    case "archive": return t.location === "archive" || (t.location === "inbox" && !!t.doneAt);
    case "spam": return t.location === "spam";
    case "trash": return t.location === "trash";
  }
  return false;
}

/** Tokens: from:, to:, subject:, is:unread|starred, has:attachment, plain words. All must match. */
export function matches(t: Thread, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return q.split(/\s+/).every((tok) => {
    const [k, ...rest] = tok.split(":");
    const v = rest.join(":");
    if (v) {
      if (k === "from") return t.messages.some((m) => (m.from.email + " " + m.from.name).toLowerCase().includes(v));
      if (k === "to") return t.messages.some((m) => m.to.some((a) => (a.email + " " + a.name).toLowerCase().includes(v)));
      if (k === "subject") return t.subject.toLowerCase().includes(v);
      if (k === "is") return v === "unread" ? t.unread : v === "starred" ? t.starred : v === "read" ? !t.unread : false;
      if (k === "has") return v === "attachment" && t.messages.some((m) => m.attachments.length > 0);
    }
    return haystack(t).includes(tok);
  });
}

const hayCache = new WeakMap<Thread, string>();
function haystack(t: Thread): string {
  let h = hayCache.get(t);
  if (h === undefined) {
    h = [t.subject, ...t.messages.flatMap((m) => [m.from.name, m.from.email, m.body])].join("\n").toLowerCase();
    hayCache.set(t, h);
  }
  return h;
}

export function list(data: MailData, folder: FolderId, query: string, now = Date.now()): Thread[] {
  const mine = mineSet(data);
  const out = data.threads.filter((t) => (query ? t.location !== "trash" || folder === "trash" : inFolder(t, folder, mine, now)) && matches(t, query));
  return out.sort((a, b) => lastDate(b) - lastDate(a));
}

export function counts(data: MailData, now = Date.now()): Record<string, number> {
  const mine = mineSet(data);
  const c: Record<string, number> = {};
  for (const t of data.threads) {
    if (inFolder(t, "inbox", mine, now) && t.unread) c.inbox = (c.inbox ?? 0) + 1;
    if (t.draft) c.drafts = (c.drafts ?? 0) + 1;
    if (t.location === "spam" && t.unread) c.spam = (c.spam ?? 0) + 1;
    for (const l of t.labels) if (t.unread && t.location !== "trash") c["label:" + l] = (c["label:" + l] ?? 0) + 1;
  }
  return c;
}

/** Same transitions the server applies, used for instant optimistic updates. */
export function applyAct(t: Thread, kind: ActKind): Thread {
  switch (kind) {
    case "archive":
      if (t.location === "trash" || t.location === "spam" || t.location === "drafts") return t;
      return { ...t, location: "archive", snoozeUntil: null };
    case "trash": return { ...t, location: "trash" };
    case "spam": return { ...t, location: "spam" };
    case "inbox": return { ...t, location: "inbox", doneAt: null };
    case "star": return { ...t, starred: !t.starred };
    case "starOn": return { ...t, starred: true };
    case "starOff": return { ...t, starred: false };
    case "important": return { ...t, important: !t.important };
    case "read": return { ...t, unread: false };
    case "unread": return { ...t, unread: true };
    case "mute": return { ...t, muted: !t.muted, location: t.muted ? t.location : "archive" };
  }
}

export function act(data: MailData, kind: ActKind, ids: string[]): MailData {
  const set = new Set(ids);
  return { ...data, threads: data.threads.map((t) => (set.has(t.id) ? applyAct(t, kind) : t)) };
}

export function snooze(data: MailData, at: number, ids: string[]): MailData {
  const set = new Set(ids);
  const iso = new Date(at).toISOString();
  return { ...data, threads: data.threads.map((t) => (set.has(t.id) ? { ...t, snoozeUntil: iso, unread: false } : t)) };
}

export function snippet(m: Message | undefined, max = 140): string {
  if (!m) return "";
  const s = m.body.replace(/^>.*$/gm, "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export function parseAddresses(input: string): Address[] {
  return input
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^(.*)<([^>]+)>$/);
      if (m) return { name: m[1].trim().replace(/^"|"$/g, ""), email: m[2].trim() };
      return { name: "", email: s };
    });
}

export const isEmail = (s: string): boolean => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);

export function initials(a: Address): string {
  const src = (a.name || a.email.split("@")[0]).replace(/[^\p{L}\p{N} ]/gu, " ").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Stable hue per address, so avatars stay recognisable across launches. */
export function hue(email: string): number {
  let h = 0;
  for (let i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function formatTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days < 6) return d.toLocaleDateString(undefined, { weekday: "short" });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return d.toLocaleDateString(undefined, { year: "2-digit", month: "numeric", day: "numeric" });
}

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
