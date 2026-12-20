import type { ActKind, Attachment, Draft, MailData, SendRequest } from "../types";

export type Mutation = { data: MailData; notice: string };
export type AttachmentBody = { filename: string; mime: string; text: string; base64: string | null };

/** One mailbox backend. Every method returns the next full MailData. */
export interface MailClient {
  readonly kind: "demo" | "remote";
  readonly account: string;
  bootstrap(current: MailData | null): Promise<MailData>;
  sync(data: MailData): Promise<Mutation>;
  act(data: MailData, kind: ActKind, ids: string[]): Promise<MailData>;
  snooze(data: MailData, at: number, ids: string[]): Promise<MailData>;
  setLabel(data: MailData, labelId: string, ids: string[]): Promise<MailData>;
  saveDraft(data: MailData, draft: Draft, threadId: string | null): Promise<MailData>;
  send(data: MailData, request: SendRequest): Promise<Mutation>;
  readAttachment(a: Attachment): Promise<AttachmentBody | null>;
  disconnect(): Promise<void>;
}
