import { inFolder, mineSet, isOutbound, snippet } from "./mail";
import type { MailData } from "./types";

/**
 * New-mail detection. Mirrors the Rust watcher (src-tauri/src/watcher.rs), which
 * does this for connected servers; Demo Mode runs the same rules here.
 */
export type Scope = "primary" | "inbox";

export type Notice = {
  threadId: string;
  messageId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  snippet: string;
};

export type NotifySettings = { enabled: boolean; sound: boolean; major: boolean; scope: Scope; intervalSecs: number };
export const NOTIFY_DEFAULTS: NotifySettings = { enabled: true, sound: true, major: true, scope: "inbox", intervalSecs: 5 };

/** Inbound ids already in the mailbox; seeding with these keeps old mail quiet. */
export function seedSeen(data: MailData): Set<string> {
  const mine = mineSet(data);
  const seen = new Set<string>();
  for (const t of data.threads) for (const m of t.messages) if (!isOutbound(m, mine)) seen.add(m.id);
  return seen;
}

/** Inbound messages not seen before, in an eligible thread. Records every inbound id. */
export function detectNew(data: MailData, seen: Set<string>, scope: Scope, now = Date.now()): Notice[] {
  const mine = mineSet(data);
  const out: Notice[] = [];
  for (const t of data.threads) {
    const eligible = inFolder(t, "inbox", mine, now) && !t.muted && (scope === "inbox" || t.category === "primary");
    for (const m of t.messages) {
      if (isOutbound(m, mine) || !m.id || seen.has(m.id)) continue;
      seen.add(m.id);
      if (!eligible) continue;
      out.push({ threadId: t.id, messageId: m.id, fromName: m.from.name, fromEmail: m.from.email, subject: m.subject || t.subject, snippet: snippet(m, 140) });
    }
  }
  return out;
}

export function unreadBadge(data: MailData, now = Date.now()): number {
  const mine = mineSet(data);
  return data.threads.filter((t) => t.unread && inFolder(t, "inbox", mine, now)).length;
}

/** One alert per batch. */
export function summarize(n: Notice[]): { title: string; body: string } | null {
  if (!n.length) return null;
  const who = (x: Notice) => x.fromName || x.fromEmail;
  if (n.length === 1) return { title: who(n[0]), body: n[0].snippet ? n[0].subject + "\n" + n[0].snippet : n[0].subject };
  const names = [...new Set(n.map(who))];
  const body = names.length === 1 ? "From " + names[0] : names.length === 2 ? "From " + names[0] + " and " + names[1] : "From " + names[0] + ", " + names[1] + " and " + (names.length - 2) + " more";
  return { title: n.length + " new messages", body };
}
