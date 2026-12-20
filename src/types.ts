/**
 * Wire types shared with the mailbox server. They mirror the server's
 * mailbox document so a MailData round-trips without loss: unknown fields
 * are carried through untouched.
 */
export type Address = { name: string; email: string };
export type Category = "primary" | "social" | "updates" | "promotions";
export type Location = "inbox" | "archive" | "spam" | "trash" | "drafts";
export type Swatch = "teal" | "ink" | "brass" | "olive" | "rose";

export type Attachment = { id: string; filename: string; mime: string; bytes: number; path: string };

export type Message = {
  id: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  deliveredTo: string | null;
  account: string;
  from: Address;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  body: string;
  html?: string | null;
  date: string;
  attachments: Attachment[];
  delivery?: "waiting" | "sent" | "failed" | null;
  direction?: "inbound" | "outbound" | null;
  [extra: string]: unknown;
};

export type DraftMode = "new" | "reply" | "replyAll" | "forward";

export type Draft = {
  mode: DraftMode;
  replyToId: string | null;
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  updatedAt: string;
  attachments: Attachment[];
  signed?: boolean;
};

export type Thread = {
  id: string;
  subject: string;
  category: Category;
  location: Location;
  labels: string[];
  plusTag: string | null;
  starred: boolean;
  important: boolean;
  unread: boolean;
  muted: boolean;
  snoozeUntil: string | null;
  doneAt?: string | null;
  messages: Message[];
  draft: Draft | null;
  [extra: string]: unknown;
};

export type Label = { id: string; name: string; swatch: Swatch };
export type Alias = { email: string; tag: string | null; name: string };

export type Settings = {
  displayName: string;
  signature: string;
  defaultFrom: string;
  [extra: string]: unknown;
};

export type MailData = {
  threads: Thread[];
  labels: Label[];
  filters: unknown[];
  settings: Settings;
  aliases: Alias[];
  gmail: string;
  outbox?: unknown[];
  sample?: boolean;
  [extra: string]: unknown;
};

export type ActKind =
  | "archive" | "trash" | "spam" | "inbox" | "star" | "starOn" | "starOff"
  | "important" | "read" | "unread" | "mute";

export type SendRequest = {
  from: string;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  body: string;
  attachments: Attachment[];
  replyToId: string | null;
  replyToMessageId: string | null;
  threadId: string | null;
  draftThreadId: string | null;
  mode: DraftMode;
  displayName: string;
};

export type SystemFolder = "inbox" | "starred" | "snoozed" | "sent" | "drafts" | "archive" | "spam" | "trash";
export type FolderId = SystemFolder | `label:${string}` | `plus:${string}`;
