import { demoMailbox, ME } from "../demo";
import { act, snooze } from "../mail";
import type { Draft, MailData, Message, SendRequest } from "../types";
import type { MailClient, Mutation } from "./types";

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const uid = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2));

/** In-memory backend with invented mail. Nothing leaves the machine. */
const INCOMING = [
  { from: { name: "Maya Chen", email: "maya@acme.test" }, subject: "Quick sync before launch?", body: "Got 10 minutes at 3? Want to walk through the rollback plan once more before Thursday." },
  { from: { name: "Build Bot", email: "builds@ci.example" }, subject: "✅ Release v2.4.0 published", body: "Tagged, signed and uploaded. Notarization passed in 48s." },
  { from: { name: "Alex Rivera", email: "alex@example.com" }, subject: "Table booked 🍜", body: "Booked for four at 7:30 on Saturday. See you there!" },
  { from: { name: "Priya Patel", email: "priya@lumen.test" }, subject: "Icon review feedback", body: "Two small tweaks on the archive glyph, otherwise ship it." },
  { from: { name: "Noah Fischer", email: "noah@harbor.test" }, subject: "Countersigned contract attached", body: "All set on our side. Looking forward to the next year together." },
];

export class DemoClient implements MailClient {
  readonly kind = "demo" as const;
  readonly account = ME.email;
  private arrivals = 0;

  /** Demo Mode's "Simulate Incoming Email": a new inbound message lands at the top of the inbox. */
  receive(data: MailData, now = Date.now()): MailData {
    const seed = INCOMING[this.arrivals++ % INCOMING.length];
    const n = this.arrivals;
    const message: Message = {
      id: "msg_incoming_" + n + "_" + uid().slice(0, 8), messageId: null, inReplyTo: null, references: [], deliveredTo: ME.email, account: "primary",
      from: seed.from, to: [ME], cc: [], bcc: [], subject: seed.subject, body: seed.body, date: new Date(now).toISOString(), attachments: [], direction: "inbound",
    };
    return {
      ...data,
      threads: [
        { id: "thr_incoming_" + n + "_" + uid().slice(0, 8), subject: seed.subject, category: "primary", location: "inbox", labels: [], plusTag: null,
          starred: false, important: false, unread: true, muted: false, snoozeUntil: null, messages: [message], draft: null },
        ...data.threads,
      ],
    };
  }

  async bootstrap(current: MailData | null): Promise<MailData> {
    return current ?? demoMailbox();
  }

  async sync(data: MailData): Promise<Mutation> {
    await tick();
    return { data, notice: "Demo Mode — you're all caught up." };
  }

  async act(data: MailData, kind: Parameters<MailClient["act"]>[1], ids: string[]) {
    return act(data, kind, ids);
  }

  async snooze(data: MailData, at: number, ids: string[]) {
    return snooze(data, at, ids);
  }

  async setLabel(data: MailData, labelId: string, ids: string[]) {
    const set = new Set(ids);
    const all = data.threads.filter((t) => set.has(t.id)).every((t) => t.labels.includes(labelId));
    return {
      ...data,
      threads: data.threads.map((t) =>
        !set.has(t.id) ? t : { ...t, labels: all ? t.labels.filter((l) => l !== labelId) : [...new Set([...t.labels, labelId])] },
      ),
    };
  }

  async saveDraft(data: MailData, draft: Draft, threadId: string | null) {
    if (threadId) return { ...data, threads: data.threads.map((t) => (t.id === threadId ? { ...t, draft } : t)) };
    const id = "thr_draft_" + uid();
    return {
      ...data,
      threads: [
        { id, subject: draft.subject || "(no subject)", category: "primary" as const, location: "drafts" as const, labels: [], plusTag: null,
          starred: false, important: false, unread: false, muted: false, snoozeUntil: null, messages: [], draft },
        ...data.threads,
      ],
    };
  }

  async send(data: MailData, r: SendRequest): Promise<Mutation> {
    const message: Message = {
      id: "msg_" + uid(), messageId: null, inReplyTo: r.replyToMessageId, references: [], deliveredTo: null, account: "primary",
      from: { name: r.displayName, email: r.from }, to: r.to, cc: r.cc, bcc: r.bcc, subject: r.subject, body: r.body,
      date: new Date().toISOString(), attachments: r.attachments, direction: "outbound", delivery: "sent",
    };
    const existing = r.threadId ? data.threads.find((t) => t.id === r.threadId) : undefined;
    const threads = existing
      ? data.threads.map((t) => (t.id === existing.id ? { ...t, messages: [...t.messages, message], draft: null } : t))
      : [
          { id: "thr_" + uid(), subject: r.subject || "(no subject)", category: "primary" as const, location: "archive" as const, labels: [],
            plusTag: null, starred: false, important: false, unread: false, muted: false, snoozeUntil: null, messages: [message], draft: null },
          ...data.threads.filter((t) => t.id !== r.draftThreadId),
        ];
    return { data: { ...data, threads }, notice: "Sent (Demo Mode — nothing left your Mac)." };
  }

  async readAttachment() {
    return null;
  }

  async disconnect() {}
}
