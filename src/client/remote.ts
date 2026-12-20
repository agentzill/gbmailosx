import { invoke } from "@tauri-apps/api/core";
import type { Attachment, Draft, MailData, SendRequest } from "../types";
import type { AttachmentBody, MailClient, Mutation } from "./types";

/**
 * Talks to the user's own mailbox server through the Rust core.
 * The webview never sees the password or the session cookie; it hands
 * the core a function name and a seroval payload and gets JSON back.
 */
async function call<T>(name: string, data?: unknown): Promise<T> {
  const { toJSONAsync, fromCrossJSON } = await import("seroval");
  const payload = data === undefined ? null : JSON.stringify(await toJSONAsync({ data }));
  const text = await invoke<string>("rpc", { name, payload });
  const value = fromCrossJSON(JSON.parse(text), { refs: new Map() }) as unknown;
  if (value instanceof Error) throw value;
  const env = value as { result?: unknown; error?: unknown } | null;
  if (env && typeof env === "object" && "error" in env && env.error) {
    throw env.error instanceof Error ? env.error : new Error(String(env.error));
  }
  return (env && typeof env === "object" && "result" in env ? env.result : value) as T;
}

const mailOf = (v: unknown): MailData => {
  const o = v as { threads?: unknown; data?: MailData };
  return Array.isArray(o?.threads) ? (v as MailData) : (o.data as MailData);
};

const mutation = (v: unknown): Mutation => {
  const o = v as { data?: MailData; notice?: string };
  return { data: mailOf(v), notice: typeof o?.notice === "string" ? o.notice : "" };
};

export class RemoteClient implements MailClient {
  readonly kind = "remote" as const;
  constructor(readonly account: string) {}

  static async connect(server: string, password: string): Promise<RemoteClient> {
    const origin = await invoke<string>("session_connect", { server, password });
    return new RemoteClient(origin);
  }

  static async restore(server: string): Promise<RemoteClient | null> {
    const ok = await invoke<boolean>("session_restore", { server });
    return ok ? new RemoteClient(server) : null;
  }

  async bootstrap(current: MailData | null) {
    return mailOf(await call("bridgeBootstrap", current));
  }
  async sync(data: MailData) {
    return mutation(await call("bridgeSync", data));
  }
  async act(data: MailData, kind: string, ids: string[]) {
    return mailOf(await call("bridgeAct", { data, kind, ids }));
  }
  async snooze(data: MailData, at: number, ids: string[]) {
    return mailOf(await call("bridgeSnooze", { data, at, ids }));
  }
  async setLabel(data: MailData, labelId: string, ids: string[]) {
    return mailOf(await call("bridgeSetLabels", { data, labelId, ids }));
  }
  async saveDraft(data: MailData, draft: Draft, threadId: string | null) {
    return mailOf(await call("bridgeSaveDraft", { data, draft, threadId }));
  }
  async send(data: MailData, request: SendRequest) {
    return mutation(await call("bridgeSend", { data, request }));
  }
  async readAttachment(a: Attachment) {
    return call<AttachmentBody | null>("bridgeReadAttachment", a);
  }
  async disconnect() {
    await invoke("session_disconnect", { server: this.account });
  }
}
