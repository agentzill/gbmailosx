import type { MailClient, Mutation } from "./client/types";
import { DemoClient } from "./client/demo";
import { inTauri } from "./env";
import { counts, esc, formatTime, hue, initials, isEmail, last, list, parseAddresses, snippet, SYSTEM_FOLDERS } from "./mail";
import { applyGlass, applyTheme, loadPrefs, resolveTheme, savePrefs, type Glass, type Prefs, type Theme } from "./prefs";
import { buildListLayout, GROUP_HEADER_HEIGHT, stickySection, visibleRange, type ListLayout } from "./list-groups";
import type { ActKind, Draft, DraftMode, FolderId, MailData, SendRequest, Thread } from "./types";
import { icon } from "./ui/icons";
import { APP_NAME } from "./brand";
import { normalizeServer } from "./setup";
import { fuzzy, snoozePresets } from "./palette-utils";
import { detectNew, seedSeen, summarize, unreadBadge, type Notice, type NotifySettings } from "./notify";
import { fitHtmlFrame, HTML_FRAME_SANDBOX, htmlIsVisible, mailHasRemoteImages, mailSrcDoc, watchHtmlFrameImages } from "./html-mail";
import type { DemoClient as Demo } from "./client/demo";

type Overlay = null | "palette" | "compose" | "settings" | "help" | "snooze" | "label";
type Compose = { mode: DraftMode; threadId: string | null; replyToId: string | null; replyToMessageId: string | null; draftThreadId: string | null; from: string; to: string; cc: string; subject: string; body: string };
type Command = { id: string; title: string; keys?: string; group: string; run: () => void };

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector(sel) as T;
const isMac = /Mac/.test(navigator.platform) || /Mac OS/.test(navigator.userAgent);
const MOD = isMac ? "⌘" : "Ctrl";

export class App {
  prefs: Prefs = loadPrefs();
  client: MailClient | null = null;
  data: MailData | null = null;
  confirmed: MailData | null = null;
  folder: FolderId = "inbox";
  query = "";
  selected: string | null = null;
  rows: Thread[] = [];
  overlay: Overlay = null;
  compose: Compose | null = null;
  paletteIndex = 0;
  pending = 0;
  queue: Promise<void> = Promise.resolve();
  gPrefix = 0;
  toastTimer = 0;
  bannerTimer = 0;
  seroval: Promise<typeof import("seroval")> | null = null;
  seen: Set<string> | null = null;
  badge = -1;
  imageOverrides = new Map<string, boolean>();

  constructor(readonly root: HTMLElement) {}

  // ───────────────────────── lifecycle
  async start(): Promise<void> {
    const q = new URLSearchParams(location.search);
    const qt = q.get("theme");
    if (qt === "light" || qt === "dark") this.prefs.theme = qt;
    applyTheme(this.prefs.theme);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.prefs.theme === "system" && applyTheme("system"));
    document.addEventListener("keydown", (e) => this.onKey(e));
    if (inTauri()) {
      const { listen } = await import("@tauri-apps/api/event");
      void listen<string>("menu", (e) => this.command(e.payload));
      // Pushed by the Rust watcher: no polling and no bot involvement in the webview.
      void listen<ServerUpdate>("mail:new-messages", (e) => void this.onServerUpdate(e.payload));
      void listen<ServerUpdate>("mail:updated", (e) => void this.onServerUpdate(e.payload));
      void listen<string>("mail:open-thread", (e) => this.openThread(e.payload));
    }
    const qs = q.get("setup");
    if (qs === "1" || qs === "2" || qs === "3") {
      // Preview hook for docs screenshots; never connects anywhere.
      return this.renderSetup(+qs as 1 | 2 | 3, { server: qs === "1" ? undefined : "https://mail.example.com", threads: 12 });
    }
    if (q.has("demo") || this.prefs.mode === "demo") {
      await this.openDemo();
      if (q.has("simulate")) setTimeout(() => this.simulateIncoming(), 400);
      return;
    }
    if (this.prefs.mode === "remote" && this.prefs.server && inTauri()) {
      const { RemoteClient } = await import("./client/remote");
      const c = await RemoteClient.restore(this.prefs.server).catch(() => null);
      if (c) return this.open(c);
    }
    this.renderOnboarding();
  }

  async openDemo(): Promise<void> {
    this.prefs.mode = "demo";
    savePrefs(this.prefs);
    await this.open(new DemoClient());
  }

  async open(client: MailClient): Promise<void> {
    this.client = client;
    this.renderShell();
    this.setBusy(true);
    try {
      this.data = this.confirmed = await client.bootstrap(null);
      this.seen = seedSeen(this.data);
      this.refreshList(true);
    } catch (e) {
      this.toast(errorText(e));
    } finally {
      this.setBusy(false);
    }
    if (client.kind === "remote") void this.configureWatcher();
  }

  // ───────────────────────── new mail + notifications
  async configureWatcher(): Promise<void> {
    if (!inTauri()) return;
    this.seroval ??= import("seroval"); // warm the decoder before the first push arrives
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("watcher_configure", { config: this.prefs.notify }).catch(() => undefined);
  }

  /** The Rust watcher saw the mailbox change; adopt it unless local edits are in flight. */
  async onServerUpdate(u: ServerUpdate): Promise<void> {
    if (this.client?.kind !== "remote") return;
    // Banner first (same tick as the native alert), then the list catches up.
    if (u.notices.length) this.showBanner(u.notices);
    if (!this.pending) {
      try {
        const { fromCrossJSON } = await (this.seroval ??= import("seroval"));
        const env = fromCrossJSON(JSON.parse(u.body), { refs: new Map() }) as { result?: MailData };
        if (env?.result && Array.isArray(env.result.threads) && !this.pending) {
          this.data = this.confirmed = env.result;
          if (this.seen) detectNew(this.data, this.seen, this.prefs.notify.scope);
          this.refreshList();
        }
      } catch {
        /* keep the current view; the next update retries */
      }
    }
  }

  /** Demo Mode: deliver a fictional email through the same pipeline real mail uses. */
  simulateIncoming(): void {
    if (this.client?.kind !== "demo" || !this.data) return;
    const next = (this.client as Demo).receive(this.data);
    this.data = this.confirmed = next;
    this.seen ??= seedSeen(this.data);
    const notices = detectNew(next, this.seen, this.prefs.notify.scope);
    if (this.folder !== "inbox" && !this.query) this.folder = "inbox";
    this.refreshList();
    void this.deliver(notices);
  }

  async deliver(notices: Notice[], test = false): Promise<void> {
    const s = summarize(notices);
    if (!s) return;
    this.showBanner(notices, test);
    const n = this.prefs.notify;
    if (!n.enabled && !test) return;
    const threadId = notices[notices.length - 1].threadId;
    if (inTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("notify_local", { title: s.title, body: s.body, threadId: test ? null : threadId, config: n }).catch(() => undefined);
    } else if ("Notification" in window) {
      const perm = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
      if (perm === "granted") {
        const note = new Notification(s.title, { body: s.body, silent: !n.sound, requireInteraction: n.major, tag: test ? "test" : threadId });
        note.onclick = () => { window.focus(); if (!test) this.openThread(threadId); note.close(); };
      }
    }
  }

  testNotification(): void {
    void this.deliver([{ threadId: "", messageId: "test", fromName: APP_NAME, fromEmail: "you@example.com", subject: "Notifications are working", snippet: "This is what new mail will look like. 🎉" }], true);
  }

  openThread(id: string): void {
    if (!this.data?.threads.some((t) => t.id === id)) return;
    if (!list(this.data, this.folder, this.query).some((t) => t.id === id)) {
      this.folder = "inbox";
      this.query = "";
      const s = $<HTMLInputElement>("#search");
      if (s) s.value = "";
      this.refreshList();
    }
    this.closeOverlay();
    this.select(id);
  }

  showBanner(notices: Notice[], test = false): void {
    const el = document.getElementById("banner");
    const s = summarize(notices);
    if (!el || !s) return;
    const first = notices[notices.length - 1];
    el.innerHTML =
      '<span class="avatar h' + Math.floor(hue(first.fromEmail) / 30) + '">' + esc(notices.length > 1 ? String(notices.length) : initials({ name: first.fromName, email: first.fromEmail })) + "</span>" +
      '<span class="banner-text"><b>' + esc(s.title) + "</b><span>" + esc(notices.length > 1 ? s.body : first.subject) + "</span>" + (notices.length === 1 && first.snippet ? "<small>" + esc(first.snippet) + "</small>" : "") + "</span>" +
      '<span class="banner-tag">' + (test ? "Test" : "New mail") + "</span>";
    el.dataset.thread = test ? "" : first.threadId;
    el.classList.remove("show", "major");
    void el.offsetWidth;
    el.classList.add("show");
    if (this.prefs.notify.major) el.classList.add("major");
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => el.classList.remove("show", "major"), 7000);
  }

  updateBadge(): void {
    if (!this.data) return;
    const n = unreadBadge(this.data);
    document.title = n ? APP_NAME + " (" + n + ")" : APP_NAME;
    if (n === this.badge) return;
    this.badge = n;
    if (inTauri()) void import("@tauri-apps/api/core").then(({ invoke }) => invoke("set_badge_count", { count: n }).catch(() => undefined));
  }

  setNotify(patch: Partial<NotifySettings>): void {
    this.prefs.notify = { ...this.prefs.notify, ...patch };
    savePrefs(this.prefs);
    void this.configureWatcher();
    if (this.overlay === "settings") this.renderOverlay();
  }

  /** Free refresh: re-reads the stored mailbox. Never wakes the bot. */
  refreshNow(): void {
    if (this.client?.kind === "remote") {
      if (inTauri()) void import("@tauri-apps/api/core").then(({ invoke }) => invoke("watcher_poke"));
      else void this.reload();
      this.toast("Checking for new mail…");
    } else this.toast("Demo Mode is up to date. Try “Simulate incoming email”.");
  }

  async reload(): Promise<void> {
    if (!this.client || !this.confirmed || this.pending) return;
    try {
      const next = await this.client.bootstrap(this.confirmed);
      if (this.pending) return;
      this.data = this.confirmed = next;
      this.refreshList();
    } catch {
      /* transient; next tick retries */
    }
  }

  /** Asks the bot to fetch from the mail provider now. This is the only path that wakes the bot. */
  async wakeBot(): Promise<void> {
    if (!this.client || !this.confirmed) return;
    this.setBusy(true);
    try {
      const r = await this.client.sync(this.confirmed);
      this.data = this.confirmed = r.data;
      this.refreshList();
      this.toast(r.notice || "Asked your bot to fetch mail.");
    } catch (e) {
      this.toast(errorText(e));
    } finally {
      this.setBusy(false);
    }
  }

  async signOut(): Promise<void> {
    this.seen = null;
    this.badge = -1;
    if (inTauri()) void import("@tauri-apps/api/core").then(({ invoke }) => invoke("set_badge_count", { count: 0 }).catch(() => undefined));
    await this.client?.disconnect().catch(() => undefined);
    this.client = null;
    this.data = this.confirmed = null;
    this.selected = null;
    this.prefs.mode = null;
    savePrefs(this.prefs);
    this.overlay = null;
    this.renderOnboarding();
  }

  // ───────────────────────── optimistic mutations
  /** Apply locally now, reconcile with the server in order. Failure reverts to the last confirmed state. */
  mutate(local: (d: MailData) => MailData, remote: (c: MailClient, base: MailData) => Promise<MailData | Mutation>, ok?: string): void {
    if (!this.client || !this.data) return;
    const client = this.client;
    this.data = local(this.data);
    this.refreshList();
    this.pending++;
    this.queue = this.queue.then(async () => {
      try {
        const r = await remote(client, this.confirmed!);
        this.confirmed = "threads" in r ? r : r.data;
        if (ok) this.toast(ok);
        else if (!("threads" in r) && r.notice) this.toast(r.notice);
      } catch (e) {
        this.toast(errorText(e));
      } finally {
        this.pending--;
        if (!this.pending && this.confirmed && this.client === client) {
          this.data = this.confirmed;
          this.refreshList();
        }
      }
    });
  }

  act(kind: ActKind, ids = this.selected ? [this.selected] : []): void {
    if (!ids.length || !this.client) return;
    const moves = kind === "archive" || kind === "trash" || kind === "spam" || kind === "mute";
    const next = moves ? this.neighbour() : this.selected;
    if (moves) this.selected = next;
    this.mutate((d) => ({ ...d, threads: d.threads.map((t) => (ids.includes(t.id) ? applyLocal(t, kind) : t)) }), (c, base) => c.act(base, kind, ids));
    if (moves) {
      const verb = { archive: "Archived", trash: "Moved to Trash", spam: "Marked as spam", mute: "Muted" }[kind as "archive"];
      this.toast(verb, () => this.mutate((d) => ({ ...d, threads: d.threads.map((t) => (ids.includes(t.id) ? applyLocal(t, "inbox") : t)) }), (c, base) => c.act(base, "inbox", ids)));
    }
  }

  snoozeFor(at: number): void {
    const ids = this.selected ? [this.selected] : [];
    if (!ids.length) return;
    const iso = new Date(at).toISOString();
    this.selected = this.neighbour();
    this.overlay = null;
    this.renderOverlay();
    this.mutate((d) => ({ ...d, threads: d.threads.map((t) => (ids.includes(t.id) ? { ...t, snoozeUntil: iso, unread: false } : t)) }), (c, base) => c.snooze(base, at, ids));
    this.toast("Snoozed until " + new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }));
  }

  toggleLabel(labelId: string): void {
    const ids = this.selected ? [this.selected] : [];
    if (!ids.length) return;
    this.closeOverlay();
    this.mutate(
      (d) => ({ ...d, threads: d.threads.map((t) => (ids.includes(t.id) ? { ...t, labels: t.labels.includes(labelId) ? t.labels.filter((l) => l !== labelId) : [...t.labels, labelId] } : t)) }),
      (c, base) => c.setLabel(base, labelId, ids),
    );
  }

  // ───────────────────────── navigation
  thread(id = this.selected): Thread | undefined {
    return id ? this.data?.threads.find((t) => t.id === id) : undefined;
  }

  neighbour(): string | null {
    const i = this.rows.findIndex((t) => t.id === this.selected);
    if (i < 0) return null;
    return this.rows[i + 1]?.id ?? this.rows[i - 1]?.id ?? null;
  }

  select(id: string | null, markRead = true): void {
    this.selected = id;
    const t = this.thread(id);
    if (t && t.unread && markRead) {
      this.mutate((d) => ({ ...d, threads: d.threads.map((x) => (x.id === t.id ? { ...x, unread: false } : x)) }), (c, base) => c.act(base, "read", [t.id]));
    } else {
      this.renderRows();
      this.renderReader();
    }
    this.scrollIntoView();
  }

  move(delta: number): void {
    if (!this.rows.length) return;
    const i = this.rows.findIndex((t) => t.id === this.selected);
    const n = Math.max(0, Math.min(this.rows.length - 1, i < 0 ? 0 : i + delta));
    this.select(this.rows[n].id);
  }

  go(folder: FolderId): void {
    this.folder = folder;
    this.query = "";
    const s = $<HTMLInputElement>("#search");
    if (s) s.value = "";
    this.selected = null;
    this.refreshList(true);
  }

  setTheme(t: Theme): void {
    this.prefs.theme = t;
    savePrefs(this.prefs);
    applyTheme(t);
    this.renderThemeButton();
    if (this.overlay === "settings") this.renderOverlay();
  }

  toggleTheme(): void {
    const dark = resolveTheme(this.prefs.theme, matchMedia("(prefers-color-scheme: dark)").matches) === "dark";
    this.setTheme(dark ? "light" : "dark");
  }

  // ───────────────────────── compose
  openCompose(mode: DraftMode = "new"): void {
    const d = this.data;
    if (!d) return;
    const t = this.thread();
    const m = t && mode !== "new" ? last(t) : undefined;
    const from = d.settings.defaultFrom || d.aliases[0]?.email || "";
    let c: Compose = { mode, threadId: null, replyToId: null, replyToMessageId: null, draftThreadId: null, from, to: "", cc: "", subject: "", body: "" };
    if (t && t.draft && (mode === "new" ? this.folder === "drafts" : true)) c = fromDraft(t, t.draft);
    else if (t && m) {
      const mine = new Set(d.aliases.map((a) => a.email.toLowerCase()));
      const outbound = m.direction === "outbound" || mine.has(m.from.email.toLowerCase());
      const peer = outbound ? m.to : [m.from];
      const quote = "\n\nOn " + new Date(m.date).toLocaleString() + ", " + (m.from.name || m.from.email) + " wrote:\n" + m.body.split("\n").map((l) => "> " + l).join("\n");
      c.threadId = mode === "forward" ? null : t.id;
      c.replyToId = m.id;
      c.replyToMessageId = m.messageId;
      if (mode === "forward") {
        c.subject = /^fwd?:/i.test(t.subject) ? t.subject : "Fwd: " + t.subject;
        c.body = "\n\n---------- Forwarded message ----------\nFrom: " + fmt(m.from) + "\nSubject: " + m.subject + "\n\n" + m.body;
      } else {
        c.to = peer.map(fmt).join(", ");
        if (mode === "replyAll") c.cc = [...m.to, ...m.cc].filter((a) => !mine.has(a.email.toLowerCase()) && !peer.some((p) => p.email === a.email)).map(fmt).join(", ");
        c.subject = /^re:/i.test(t.subject) ? t.subject : "Re: " + t.subject;
        c.body = quote;
      }
      if (d.settings.signature) c.body = "\n\n" + d.settings.signature + c.body;
    } else if (d.settings.signature) c.body = "\n\n" + d.settings.signature;
    this.compose = c;
    this.overlay = "compose";
    this.renderOverlay();
    requestAnimationFrame(() => {
      const f = $<HTMLInputElement | HTMLTextAreaElement>(c.to ? "#c-body" : "#c-to");
      f?.focus();
      if (f instanceof HTMLTextAreaElement) f.setSelectionRange(0, 0);
    });
  }

  readCompose(): Compose | null {
    if (!this.compose) return null;
    const v = (id: string) => $<HTMLInputElement>("#" + id)?.value ?? "";
    Object.assign(this.compose, { from: v("c-from"), to: v("c-to"), cc: v("c-cc"), subject: v("c-subject"), body: v("c-body") });
    return this.compose;
  }

  send(): void {
    const c = this.readCompose();
    const d = this.data;
    if (!c || !d) return;
    const to = parseAddresses(c.to);
    const cc = parseAddresses(c.cc);
    const bad = [...to, ...cc].find((a) => !isEmail(a.email));
    if (!to.length) return this.composeError("Add at least one recipient.");
    if (bad) return this.composeError("“" + bad.email + "” doesn’t look like an email address.");
    const req: SendRequest = {
      from: c.from, to, cc, bcc: [], subject: c.subject, body: c.body, attachments: [], replyToId: c.replyToId, replyToMessageId: c.replyToMessageId,
      threadId: c.threadId, draftThreadId: c.draftThreadId, mode: c.mode, displayName: d.aliases.find((a) => a.email === c.from)?.name || d.settings.displayName,
    };
    this.compose = null;
    this.closeOverlay();
    this.toast(this.client?.kind === "remote" ? "Handing off to your bot for approval…" : "Sending…");
    this.mutate((x) => x, (cl, base) => cl.send(base, req));
  }

  saveDraft(): void {
    const c = this.readCompose();
    this.compose = null;
    this.closeOverlay();
    if (!c || (!c.to.trim() && !c.subject.trim() && !stripSig(c.body, this.data).trim())) return;
    const draft: Draft = { mode: c.mode, replyToId: c.replyToId, from: c.from, to: c.to, cc: c.cc, bcc: "", subject: c.subject, body: c.body, updatedAt: new Date().toISOString(), attachments: [], signed: true };
    const tid = c.threadId ?? c.draftThreadId;
    this.mutate((x) => x, (cl, base) => cl.saveDraft(base, draft, tid), "Draft saved.");
  }

  composeError(text: string): void {
    const el = $("#c-error");
    if (el) el.textContent = text;
  }

  // ───────────────────────── keyboard
  onKey(e: KeyboardEvent): void {
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;
    if (mod && k.toLowerCase() === "k") return stop(e, () => this.togglePalette());
    if (mod && e.shiftKey && k.toLowerCase() === "l") return stop(e, () => this.toggleTheme());
    if (mod && k === ",") return stop(e, () => this.openOverlay("settings"));
    if (mod && k.toLowerCase() === "n" && this.client) return stop(e, () => this.openCompose());
    if (this.overlay === "compose") {
      if (mod && k === "Enter") return stop(e, () => this.send());
      if (k === "Escape") return stop(e, () => this.saveDraft());
      return;
    }
    if (this.overlay === "palette") return this.onPaletteKey(e);
    if (this.overlay) {
      if (k === "Escape") return stop(e, () => this.closeOverlay());
      if (this.overlay === "snooze" && /^[1-3]$/.test(k)) return stop(e, () => this.snoozeFor(snoozePresets()[+k - 1].at));
      return;
    }
    const target = e.target as HTMLElement;
    if (target.matches("input, textarea, select, [contenteditable]")) {
      const input = target as HTMLInputElement;
      if (k === "Escape") return stop(e, () => { input.blur(); if (input.id === "search" && this.query) { input.value = ""; this.onSearch(""); } });
      if (k === "Enter" && input.id === "search") return stop(e, () => { input.blur(); if (this.rows[0]) this.select(this.rows[0].id); });
      if (k === "ArrowDown" && input.id === "search") return stop(e, () => { input.blur(); this.move(1); });
      return;
    }
    if (!this.client || mod || e.altKey) return;
    if (this.gPrefix && Date.now() - this.gPrefix < 1200) {
      this.gPrefix = 0;
      const map: Record<string, FolderId> = { i: "inbox", s: "starred", t: "sent", d: "drafts", a: "archive", b: "snoozed" };
      if (map[k]) return stop(e, () => this.go(map[k]));
    }
    const keymap: Record<string, () => void> = {
      j: () => this.move(1), ArrowDown: () => this.move(1), k: () => this.move(-1), ArrowUp: () => this.move(-1),
      c: () => this.openCompose(), r: () => this.openCompose("reply"), a: () => this.openCompose("replyAll"), f: () => this.openCompose("forward"),
      e: () => this.act("archive"), y: () => this.act("archive"), "#": () => this.act("trash"), Backspace: () => this.act("trash"), Delete: () => this.act("trash"),
      s: () => this.act("star"), "!": () => this.act("spam"), m: () => this.act("mute"), U: () => this.act("unread"), u: () => this.act("unread"), I: () => this.act("read"),
      b: () => { if (this.selected) this.openOverlay("snooze"); }, l: () => { if (this.selected) this.openOverlay("label"); },
      "/": () => $<HTMLInputElement>("#search")?.focus(), "?": () => this.openOverlay("help"), g: () => { this.gPrefix = Date.now(); },
      Escape: () => this.select(null),
    };
    const fn = keymap[k];
    if (fn) stop(e, fn);
  }

  onSearch(q: string): void {
    this.query = q;
    this.refreshList(true);
  }

  // ───────────────────────── commands
  commands(): Command[] {
    const has = !!this.client;
    const sel = has && !!this.selected;
    const cmds: (Command | false)[] = [
      has && { id: "compose", title: "New message", keys: "C", group: "Mail", run: () => this.openCompose() },
      sel && { id: "reply", title: "Reply", keys: "R", group: "Message", run: () => this.openCompose("reply") },
      sel && { id: "replyAll", title: "Reply all", keys: "A", group: "Message", run: () => this.openCompose("replyAll") },
      sel && { id: "forward", title: "Forward", keys: "F", group: "Message", run: () => this.openCompose("forward") },
      sel && { id: "archive", title: "Archive", keys: "E", group: "Message", run: () => this.act("archive") },
      sel && { id: "trash", title: "Move to Trash", keys: "#", group: "Message", run: () => this.act("trash") },
      sel && { id: "star", title: "Star / unstar", keys: "S", group: "Message", run: () => this.act("star") },
      sel && { id: "unread", title: "Mark as unread", keys: "U", group: "Message", run: () => this.act("unread") },
      sel && { id: "snooze", title: "Snooze…", keys: "B", group: "Message", run: () => this.openOverlay("snooze") },
      sel && { id: "label", title: "Label…", keys: "L", group: "Message", run: () => this.openOverlay("label") },
      sel && { id: "spam", title: "Report spam", keys: "!", group: "Message", run: () => this.act("spam") },
      has && { id: "search", title: "Search mail", keys: "/", group: "Mail", run: () => $<HTMLInputElement>("#search")?.focus() },
      has && { id: "sync", title: "Check for new mail", group: "Mail", run: () => this.refreshNow() },
      this.client?.kind === "demo" && { id: "simulate", title: "Simulate incoming email", group: "Mail", run: () => this.simulateIncoming() },
      this.client?.kind === "remote" && { id: "wake", title: "Ask bot to fetch mail now (wakes the bot)", group: "Mail", run: () => void this.wakeBot() },
      { id: "testNotification", title: "Send test notification", group: "Notifications", run: () => this.testNotification() },
      ...(has ? SYSTEM_FOLDERS.map((f) => ({ id: "go:" + f.id, title: "Go to " + f.name, group: "Navigate", run: () => this.go(f.id) })) : []),
      ...(has ? (this.data?.labels ?? []).map((l) => ({ id: "go:label:" + l.id, title: "Go to label " + l.name, group: "Navigate", run: () => this.go(("label:" + l.id) as FolderId) })) : []),
      { id: "theme", title: "Toggle light / dark", keys: "⇧" + MOD + "L", group: "Appearance", run: () => this.toggleTheme() },
      { id: "dark", title: "Dark mode", group: "Appearance", run: () => this.setTheme("dark") },
      { id: "light", title: "Light mode", group: "Appearance", run: () => this.setTheme("light") },
      { id: "system", title: "Match system appearance", group: "Appearance", run: () => this.setTheme("system") },
      { id: "settings", title: "Settings", keys: MOD + ",", group: "App", run: () => this.openOverlay("settings") },
      { id: "help", title: "Keyboard shortcuts", keys: "?", group: "App", run: () => this.openOverlay("help") },
      has && { id: "signout", title: this.client?.kind === "demo" ? "Exit Demo Mode" : "Sign out", group: "App", run: () => void this.signOut() },
    ];
    return cmds.filter(Boolean) as Command[];
  }

  command(id: string): void {
    if (id === "palette") return this.togglePalette();
    if (id === "new") return this.openCompose();
    this.commands().find((c) => c.id === id)?.run();
  }

  filteredCommands(): Command[] {
    const q = ($<HTMLInputElement>("#p-input")?.value ?? "").toLowerCase().trim();
    const all = this.commands();
    if (!q) return all;
    return all.map((c) => ({ c, s: fuzzy(c.title.toLowerCase(), q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.c);
  }

  togglePalette(): void {
    if (this.overlay === "palette") return this.closeOverlay();
    if (this.overlay === "compose") return;
    this.paletteIndex = 0;
    this.openOverlay("palette");
    requestAnimationFrame(() => $<HTMLInputElement>("#p-input")?.focus());
  }

  onPaletteKey(e: KeyboardEvent): void {
    const items = this.filteredCommands();
    if (e.key === "Escape") return stop(e, () => this.closeOverlay());
    if (e.key === "ArrowDown") return stop(e, () => { this.paletteIndex = Math.min(items.length - 1, this.paletteIndex + 1); this.renderPaletteList(); });
    if (e.key === "ArrowUp") return stop(e, () => { this.paletteIndex = Math.max(0, this.paletteIndex - 1); this.renderPaletteList(); });
    if (e.key === "Enter") return stop(e, () => { const c = items[this.paletteIndex]; this.closeOverlay(); c?.run(); });
  }

  // ───────────────────────── overlays
  openOverlay(o: Overlay): void {
    this.overlay = o;
    this.renderOverlay();
  }

  closeOverlay(): void {
    this.overlay = null;
    this.renderOverlay();
  }

  // ───────────────────────── rendering
  renderOnboarding(): void {
    this.root.innerHTML =
      '<div class="drag" data-tauri-drag-region></div><main class="onboard"><div class="onboard-card">' +
      '<img class="onboard-logo" src="/icon.svg" alt="" width="72" height="72" /><h1>' + esc(APP_NAME) + '</h1>' +
      '<p class="lede">A fast, keyboard-first Mac client for your self-hosted mailbox.</p>' +
      '<button class="btn primary big" id="demo">' + icon("sparkle") + "<span>Try Demo Mode</span></button>" +
      '<p class="hint">Invented sample mail. Nothing is sent or received.</p>' +
      '<div class="sep"><span>or use your own mailbox</span></div>' +
      '<button class="btn big" id="setup">Set up your server…</button>' +
      '<p class="hint">A guided 3-step setup. You need your server URL and its password.</p></div>' +
      '<button class="ghost icon-btn theme-float" id="theme-toggle" aria-label="Toggle theme"></button></main>';
    this.renderThemeButton();
    $("#demo").onclick = () => void this.openDemo();
    $("#setup").onclick = () => this.renderSetup(1);
    $("#theme-toggle").onclick = () => this.toggleTheme();
  }

  /** Guided account setup: server URL → password → verify, Keychain and notifications. */
  renderSetup(step: 1 | 2 | 3, state: { server?: string; client?: MailClient; threads?: number } = {}): void {
    const desktop = inTauri();
    const steps = ["Server", "Password", "Finish"];
    const rail = '<ol class="steps" aria-label="Setup progress">' + steps.map((s, i) =>
      '<li class="' + (i + 1 < step ? "done" : i + 1 === step ? "now" : "") + '"' + (i + 1 === step ? ' aria-current="step"' : "") + "><b>" + (i + 1 < step ? "✓" : i + 1) + "</b><span>" + s + "</span></li>").join("") + "</ol>";
    let body = "";
    if (step === 1) {
      body =
        "<h2>Step 1 · Your mail server</h2>" +
        '<p class="lede">Enter the web address of your own mailbox server. ' + esc(APP_NAME) + " has no default server and never connects anywhere you did not type here.</p>" +
        '<form id="wiz" class="form" autocomplete="off"><label><span>Server URL</span>' +
        '<input id="server" type="url" inputmode="url" placeholder="https://mail.example.com" required spellcheck="false" autofocus /></label>' +
        '<p class="error" id="wiz-error" role="alert"></p>' +
        '<div class="wiz-actions"><button class="btn" type="button" id="back">Back</button><button class="btn primary" type="submit">Continue</button></div></form>';
    } else if (step === 2) {
      body =
        "<h2>Step 2 · Mailbox password</h2>" +
        '<p class="lede">Enter the password you use to sign in to <b>' + esc(hostOf(state.server ?? "")) + "</b>. It is saved only in the macOS Keychain and only ever sent to this server.</p>" +
        '<form id="wiz" class="form" autocomplete="off"><label><span>Password</span>' +
        '<input id="password" type="password" placeholder="••••••••" required autofocus' + (desktop ? "" : " disabled") + " /></label>" +
        '<p class="error" id="wiz-error" role="alert"></p>' +
        '<div class="wiz-actions"><button class="btn" type="button" id="back">Back</button><button class="btn primary" type="submit"' + (desktop ? "" : " disabled") + ">Connect</button></div>" +
        (desktop ? "" : '<p class="hint">Connecting to a server needs the desktop app. Demo Mode works here.</p>') + "</form>";
    } else {
      body =
        "<h2>Step 3 · You’re connected</h2>" +
        '<ul class="checks"><li>✓ Signed in to <b>' + esc(hostOf(state.server ?? "")) + "</b></li>" +
        "<li>✓ Found " + (state.threads ?? 0) + " conversation" + (state.threads === 1 ? "" : "s") + "</li>" +
        "<li>✓ Password saved to the macOS Keychain</li></ul>" +
        '<label class="toggle-row"><input type="checkbox" id="wiz-notify"' + (this.prefs.notify.enabled ? " checked" : "") + " /><span>Notify me when new mail arrives</span></label>" +
        '<button class="btn big" id="wiz-test">' + icon("bell") + "<span>Allow &amp; send a test notification</span></button>" +
        '<p class="hint">macOS asks once. You can change this later in System Settings → Notifications.</p>' +
        '<div class="wiz-actions"><button class="btn primary big" id="finish">Open Inbox</button></div>';
    }
    this.root.innerHTML =
      '<div class="drag" data-tauri-drag-region></div><main class="onboard"><div class="onboard-card wizard">' + rail + body + "</div>" +
      '<button class="ghost icon-btn theme-float" id="theme-toggle" aria-label="Toggle theme"></button></main>';
    this.renderThemeButton();
    $("#theme-toggle").onclick = () => this.toggleTheme();
    const back = this.root.querySelector<HTMLButtonElement>("#back");
    if (back) back.onclick = () => (step === 1 ? this.renderOnboarding() : this.renderSetup(1, { server: state.server }));
    const err = () => $("#wiz-error");
    if (step === 1) {
      const input = $<HTMLInputElement>("#server");
      input.value = state.server ?? this.prefs.server ?? "";
      $<HTMLFormElement>("#wiz").onsubmit = (ev) => {
        ev.preventDefault();
        const url = normalizeServer(input.value);
        if (!url) { err().textContent = "Enter a full address like https://mail.example.com (http:// is only allowed for localhost)."; return; }
        this.renderSetup(2, { server: url });
      };
    } else if (step === 2) {
      $<HTMLFormElement>("#wiz").onsubmit = async (ev) => {
        ev.preventDefault();
        const btn = $<HTMLButtonElement>("#wiz button[type=submit]");
        const pw = $<HTMLInputElement>("#password");
        err().textContent = "";
        btn.disabled = true;
        btn.textContent = "Connecting…";
        try {
          const { RemoteClient } = await import("./client/remote");
          const c = await RemoteClient.connect(state.server ?? "", pw.value);
          pw.value = "";
          const data = await c.bootstrap(null);
          this.prefs = { ...this.prefs, mode: "remote", server: c.account };
          savePrefs(this.prefs);
          this.renderSetup(3, { server: state.server, client: c, threads: data.threads.length });
        } catch (e) {
          err().textContent = errorText(e);
          btn.disabled = false;
          btn.textContent = "Connect";
        }
      };
    } else {
      $<HTMLInputElement>("#wiz-notify").onchange = (ev) => this.setNotify({ enabled: (ev.target as HTMLInputElement).checked });
      $("#wiz-test").onclick = () => this.testNotification();
      $("#finish").onclick = () => { if (state.client) void this.open(state.client); };
    }
  }

  renderShell(): void {
    this.root.innerHTML =
      '<div class="app density-' + this.prefs.density + '"><aside class="sidebar"><div class="resize" data-resize="sidebar" title="Drag to resize · double-click to reset"></div><div class="titlebar" data-tauri-drag-region></div>' +
      '<button class="btn primary compose-btn" id="compose">' + icon("compose") + "<span>Compose</span><kbd>C</kbd></button>" +
      '<nav id="folders" class="folders" aria-label="Mailboxes"></nav>' +
      '<div class="sidebar-foot"><div class="account" id="account"></div><div class="foot-actions">' +
      '<button class="ghost icon-btn" id="theme-toggle" aria-label="Toggle theme"></button>' +
      '<button class="ghost icon-btn" id="palette-btn" title="Command palette (' + MOD + 'K)" aria-label="Command palette">' + icon("command") + "</button>" +
      '<button class="ghost icon-btn" id="settings-btn" title="Settings (' + MOD + ',)" aria-label="Settings">' + icon("gear") + "</button></div></div></aside>" +
      '<section class="list-pane"><div class="resize" data-resize="list" title="Drag to resize · double-click to reset"></div><header class="list-head" data-tauri-drag-region><h2 id="folder-title" data-tauri-drag-region></h2>' +
      '<span class="head-actions tool-capsule">' + (this.client?.kind === "demo" ? '<button class="ghost icon-btn" id="simulate" title="Simulate incoming email" aria-label="Simulate incoming email">' + icon("bell") + "</button>" : "") +
      '<button class="ghost icon-btn" id="sync" title="Check for new mail" aria-label="Check for new mail">' + icon("refresh") + "</button></span></header>" +
      '<div class="search-wrap">' + icon("search") + '<input id="search" type="search" placeholder="Search" spellcheck="false" autocomplete="off" /><kbd>/</kbd></div>' +
      '<div class="viewport" id="viewport" tabindex="-1" role="listbox" aria-label="Messages"><div class="group-sticky" id="group-sticky" aria-hidden="true" hidden></div><div class="spacer" id="spacer"></div></div></section>' +
      '<section class="reader-pane" id="reader"></section></div><div id="overlay"></div><div id="toast" class="toast" role="status" aria-live="polite"></div><button id="banner" class="banner" role="alert" aria-live="assertive"></button>';
    $("#compose").onclick = () => this.openCompose();
    $("#theme-toggle").onclick = () => this.toggleTheme();
    $("#palette-btn").onclick = () => this.togglePalette();
    const sim = document.getElementById("simulate");
    if (sim) sim.onclick = () => this.simulateIncoming();
    $("#settings-btn").onclick = () => this.openOverlay("settings");
    $("#sync").onclick = () => this.refreshNow();
    $("#banner").onclick = () => { const id = $("#banner").dataset.thread; $("#banner").classList.remove("show", "major"); if (id) this.openThread(id); };
    $<HTMLInputElement>("#search").oninput = (e) => this.onSearch((e.target as HTMLInputElement).value);
    const vp = $("#viewport");
    let raf = 0;
    vp.addEventListener("scroll", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => this.renderRows()); }, { passive: true });
    new ResizeObserver(() => this.renderRows()).observe(vp);
    vp.addEventListener("click", (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>("[data-id]");
      if (!row) return;
      if ((e.target as HTMLElement).closest(".row-star")) return this.act("star", [row.dataset.id!]);
      this.select(row.dataset.id!);
    });
    $("#folders").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-folder]");
      if (b) this.go(b.dataset.folder as FolderId);
    });
    $("#reader").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cmd]");
      if (b) this.command(b.dataset.cmd!);
    });
    this.renderThemeButton();
    this.renderAccount();
    this.renderSidebar();
    this.renderReader();
  }

  renderThemeButton(): void {
    const b = $("#theme-toggle");
    if (!b) return;
    const dark = document.documentElement.classList.contains("dark");
    b.innerHTML = icon(dark ? "sun" : "moon");
    b.title = (dark ? "Switch to Light Mode" : "Switch to Dark Mode") + " (⇧" + MOD + "L)";
    b.setAttribute("aria-pressed", String(dark));
  }

  renderAccount(): void {
    const el = $("#account");
    if (!el || !this.client) return;
    const demo = this.client.kind === "demo";
    el.innerHTML = '<span class="status ' + (demo ? "demo" : "live") + '"></span><span class="acct-text"><b>' + (demo ? "Demo Mode" : "Connected") + "</b><small>" + esc(demo ? "you@example.com" : hostOf(this.client.account)) + "</small></span>";
  }

  refreshList(resetScroll = false): void {
    if (!this.data) return;
    this.rows = list(this.data, this.folder, this.query);
    if (this.selected && !this.rows.some((t) => t.id === this.selected)) this.selected = null;
    if (!this.selected && this.rows.length && !this.query) this.selected = this.rows[0].id;
    if (resetScroll) {
      const vp = $("#viewport");
      if (vp) vp.scrollTop = 0;
    }
    this.renderSidebar();
    this.renderRows();
    this.renderReader();
    this.updateBadge();
  }

  renderSidebar(): void {
    const el = $("#folders");
    if (!el || !this.data) return;
    const c = counts(this.data);
    const item = (id: string, name: string, ic: string, n = 0) =>
      '<button class="folder' + (this.folder === id ? " active" : "") + '" data-folder="' + esc(id) + '">' + ic + "<span>" + esc(name) + "</span>" + (n ? "<em>" + n + "</em>" : "") + "</button>";
    let html = SYSTEM_FOLDERS.map((f) => item(f.id, f.name, icon(f.icon), c[f.id] ?? 0)).join("");
    if (this.data.labels.length) html += "<h3>Labels</h3>" + this.data.labels.map((l) => item("label:" + l.id, l.name, '<i class="swatch sw-' + l.swatch + '"></i>', c["label:" + l.id] ?? 0)).join("");
    const tags = this.data.aliases.filter((a) => a.tag);
    if (tags.length) html += "<h3>Addresses</h3>" + tags.map((a) => item("plus:" + a.tag, a.name || a.tag!, icon("at"))).join("");
    el.innerHTML = html;
    const title = $("#folder-title");
    if (title) title.textContent = this.query ? "Search" : folderName(this.folder, this.data);
  }

  rowHeight(): number {
    return this.prefs.density === "compact" ? 58 : 78;
  }

  layout: ListLayout | null = null;

  /** Virtualised: only rows in (and just around) the viewport exist in the DOM. Rows are grouped into Today / Yesterday / Earlier sections. */
  renderRows(): void {
    const vp = $("#viewport");
    const spacer = $("#spacer");
    if (!vp || !spacer) return;
    const h = this.rowHeight();
    const now = new Date();
    const layout = buildListLayout(this.rows, h, now);
    this.layout = layout;
    spacer.style.height = layout.totalHeight + "px";
    const sticky = $("#group-sticky");
    if (!this.rows.length) {
      spacer.innerHTML = '<div class="empty">' + icon(this.query ? "search" : "inbox", "big") + "<p>" + (this.query ? "No messages match “" + esc(this.query) + "”." : this.folder === "inbox" ? "Inbox zero. Nice." : "Nothing here.") + "</p></div>";
      if (sticky) sticky.hidden = true;
      return;
    }
    const viewH = vp.clientHeight || 900;
    const { start, end } = visibleRange(layout, vp.scrollTop - 6 * h, vp.scrollTop + viewH + 6 * h);
    let html = "";
    const labels = new Map((this.data?.labels ?? []).map((l) => [l.id, l]));
    for (let k = start; k < end; k++) {
      const item = layout.items[k];
      if (item.kind === "header") {
        html += '<div class="list-group" role="presentation" data-top="' + item.top + '"><span>' + esc(item.label) + "</span></div>";
        continue;
      }
      const t = this.rows[item.index];
      const m = last(t);
      const who = m ? (m.direction === "outbound" ? "To: " + (m.to[0]?.name || m.to[0]?.email || "") : m.from.name || m.from.email) : "Draft";
      const face = m ? (m.direction === "outbound" ? m.to[0] ?? m.from : m.from) : { name: "", email: "?" };
      const n = t.messages.length;
      const chips = t.labels.map((id) => labels.get(id)).filter(Boolean).map((l) => '<i class="chip sw-' + l!.swatch + '">' + esc(l!.name) + "</i>").join("");
      html +=
        '<div class="row' + (t.unread ? " unread" : "") + (t.id === this.selected ? " selected" : "") + '" data-id="' + esc(t.id) + '" role="option" aria-selected="' + (t.id === this.selected) + '" data-top="' + item.top + '">' +
        '<span class="avatar h' + Math.floor(hue(face.email) / 30) + '">' + esc(initials(face)) + "</span>" +
        '<span class="row-main"><span class="row-top"><span class="who">' + esc(who) + (n > 1 ? "<small>" + n + "</small>" : "") + "</span>" +
        (m?.attachments.length ? icon("paperclip", "clip") : "") + "<time>" + esc(m ? formatTime(m.date, now) : "") + "</time></span>" +
        '<span class="subject">' + (t.draft ? '<b class="draft">Draft</b> ' : "") + "<span>" + esc(t.subject || "(no subject)") + "</span>" + chips + "</span>" +
        '<span class="snippet">' + esc(snippet(m)) + "</span></span>" +
        '<button class="row-star' + (t.starred ? " on" : "") + '" aria-label="Star" tabindex="-1">' + icon("star") + "</button></div>";
    }
    spacer.innerHTML = html;
    for (const el of Array.from(spacer.children) as HTMLElement[]) el.style.transform = "translateY(" + el.dataset.top + "px)";
    this.renderStickyHeader();
  }

  /** Keep the floating section label in sync with the scroll position. */
  renderStickyHeader(): void {
    const vp = $("#viewport");
    const sticky = $("#group-sticky");
    if (!vp || !sticky || !this.layout) return;
    const state = stickySection(this.layout, vp.scrollTop, GROUP_HEADER_HEIGHT);
    if (!state) {
      sticky.hidden = true;
      return;
    }
    sticky.hidden = false;
    if (sticky.textContent !== state.label) sticky.textContent = state.label;
    sticky.style.transform = "translateY(" + state.shift + "px)";
  }

  scrollIntoView(): void {
    const vp = $("#viewport");
    const i = this.rows.findIndex((t) => t.id === this.selected);
    if (!vp || i < 0) return;
    const h = this.rowHeight();
    const layout = this.layout && this.layout.rowTops.length === this.rows.length ? this.layout : buildListLayout(this.rows, h);
    const top = layout.rowTops[i] ?? i * h;
    // Leave room for the sticky section header so the selected row is never hidden beneath it.
    const inset = layout.grouped ? GROUP_HEADER_HEIGHT : 0;
    if (top - inset < vp.scrollTop) vp.scrollTop = Math.max(0, top - inset);
    else if (top + h > vp.scrollTop + vp.clientHeight) vp.scrollTop = top + h - vp.clientHeight;
  }

  renderReader(): void {
    const el = $("#reader");
    if (!el) return;
    const t = this.thread();
    if (!t) {
      el.innerHTML = '<div class="titlebar" data-tauri-drag-region></div><div class="reader-empty">' + icon("mail", "big") + "<p>Select a conversation</p><small><kbd>J</kbd> <kbd>K</kbd> to move · <kbd>" + MOD + "K</kbd> for commands</small></div>";
      return;
    }
    const tb = (cmd: string, ic: string, label: string, keys: string, on = false) =>
      '<button class="ghost icon-btn' + (on ? " on" : "") + '" data-cmd="' + cmd + '" title="' + label + " (" + keys + ')" aria-label="' + label + '">' + icon(ic) + "</button>";
    const labels = new Map((this.data?.labels ?? []).map((l) => [l.id, l]));
    el.innerHTML =
      '<div class="reader-bar" data-tauri-drag-region>' +
      '<span class="tool-capsule">' + tb("archive", "archive", "Archive", "E") + tb("trash", "trash", "Delete", "#") + tb("spam", "alert", "Spam", "!") +
      '<span class="bar-sep"></span>' + tb("unread", "unread", "Mark unread", "U") + tb("snooze", "clock", "Snooze", "B") + tb("label", "tag", "Label", "L") + tb("star", "star", "Star", "S", t.starred) + "</span>" +
      '<span class="grow" data-tauri-drag-region></span>' +
      '<span class="tool-capsule">' + tb("reply", "reply", "Reply", "R") + tb("forward", "forward", "Forward", "F") + "</span></div>" +
      '<article class="reader-scroll"><h1 class="reader-subject">' + esc(t.subject || "(no subject)") +
      t.labels.map((id) => labels.get(id)).filter(Boolean).map((l) => '<i class="chip sw-' + l!.swatch + '">' + esc(l!.name) + "</i>").join("") + "</h1>" +
      t.messages.map((m) => {
        const useHtml = typeof m.html === "string" && htmlIsVisible(m.html);
        const showImages = this.imageOverrides.get(m.id) ?? this.prefs.showRemoteImages;
        const hasRemote = useHtml && mailHasRemoteImages(m.html!);
        const bodyHtml = useHtml
          ? '<div class="mail-html-wrap">' +
            (!showImages && hasRemote
              ? '<div class="mail-html-bar"><span>Remote images are hidden</span><button type="button" class="btn sm" data-img-toggle="' + esc(m.id) + '">Show images</button></div>'
              : "") +
            '<iframe class="mail-html-frame" title="HTML message" sandbox="' + HTML_FRAME_SANDBOX + '" data-msg-id="' + esc(m.id) + '"></iframe></div>'
          : '<div class="body">' + linkify(esc(m.body || htmlToText(m.html))) + "</div>";
        return (
          '<section class="msg"><header><span class="avatar h' + Math.floor(hue(m.from.email) / 30) + '">' + esc(initials(m.from)) + "</span>" +
          '<span class="msg-meta"><b>' + esc(m.from.name || m.from.email) + "</b> <small>&lt;" + esc(m.from.email) + "&gt;</small><br><small>to " + esc(m.to.map((a) => a.name || a.email).join(", ")) + (m.cc.length ? ", cc " + esc(m.cc.map((a) => a.name || a.email).join(", ")) : "") + "</small></span>" +
          "<time>" + esc(new Date(m.date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })) + "</time></header>" +
          bodyHtml +
          (m.attachments.length ? '<div class="atts">' + m.attachments.map((a) => '<span class="att">' + icon("paperclip") + esc(a.filename) + "<small>" + prettyBytes(a.bytes) + "</small></span>").join("") + "</div>" : "") +
          (m.delivery === "waiting" ? '<p class="delivery">Waiting for your approval in the bot</p>' : m.delivery === "failed" ? '<p class="delivery failed">Not sent</p>' : "") +
          "</section>"
        );
      }).join("") +
      (t.draft && !t.messages.length ? '<section class="msg"><div class="body">' + esc(t.draft.body) + "</div></section>" : "") +
      '<div class="reply-bar"><button class="btn" data-cmd="reply">' + icon("reply") + 'Reply</button><button class="btn" data-cmd="replyAll">' + icon("reply") + 'Reply all</button><button class="btn" data-cmd="forward">' + icon("forward") + "Forward</button></div></article>";

    const byId = new Map(t.messages.map((m) => [m.id, m]));
    el.querySelectorAll<HTMLIFrameElement>("iframe.mail-html-frame").forEach((frame) => {
      const m = byId.get(frame.dataset.msgId ?? "");
      if (!m?.html) return;
      const showImages = this.imageOverrides.get(m.id) ?? this.prefs.showRemoteImages;
      frame.addEventListener("load", () => {
        fitHtmlFrame(frame);
        watchHtmlFrameImages(frame);
      });
      frame.srcdoc = mailSrcDoc(m.html, { showRemoteImages: showImages });
    });
    el.querySelectorAll<HTMLButtonElement>("[data-img-toggle]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.imgToggle;
        if (!id) return;
        const current = this.imageOverrides.get(id) ?? this.prefs.showRemoteImages;
        this.imageOverrides.set(id, !current);
        this.renderReader();
      };
    });
  }

  renderOverlay(): void {
    const el = $("#overlay");
    if (!el) return;
    if (!this.overlay) {
      el.innerHTML = "";
      el.className = "";
      return;
    }
    el.className = "scrim";
    el.onclick = (e) => {
      if (e.target === el) {
        if (this.overlay === "compose") this.saveDraft();
        else this.closeOverlay();
      }
    };
    if (this.overlay === "palette") {
      el.innerHTML = '<div class="palette" role="dialog" aria-label="Command palette"><div class="p-head">' + icon("search") + '<input id="p-input" placeholder="Search or jump to…" spellcheck="false" autocomplete="off" /><kbd>esc</kbd></div><ul id="p-list" role="listbox"></ul></div>';
      $<HTMLInputElement>("#p-input").oninput = () => { this.paletteIndex = 0; this.renderPaletteList(); };
      $("#p-list").onclick = (e) => {
        const li = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
        if (!li) return;
        const c = this.filteredCommands()[+li.dataset.i!];
        this.closeOverlay();
        c?.run();
      };
      this.renderPaletteList();
    } else if (this.overlay === "compose" && this.compose && this.data) {
      const c = this.compose;
      const d = this.data;
      const title = { new: "New message", reply: "Reply", replyAll: "Reply all", forward: "Forward" }[c.mode];
      el.innerHTML =
        '<form class="sheet compose" id="compose-form" role="dialog" aria-label="' + title + '"><header><b>' + title + '</b><button type="button" class="ghost icon-btn" id="c-close" aria-label="Close">' + icon("x") + "</button></header>" +
        '<label class="field"><span>From</span><select id="c-from">' + d.aliases.map((a) => '<option value="' + esc(a.email) + '"' + (a.email === c.from ? " selected" : "") + ">" + esc((a.name ? a.name + " " : "") + "<" + a.email + ">") + "</option>").join("") + "</select></label>" +
        '<label class="field"><span>To</span><input id="c-to" value="' + esc(c.to) + '" placeholder="name@example.com" spellcheck="false" /></label>' +
        '<label class="field"><span>Cc</span><input id="c-cc" value="' + esc(c.cc) + '" spellcheck="false" /></label>' +
        '<label class="field"><span>Subject</span><input id="c-subject" value="' + esc(c.subject) + '" /></label>' +
        '<textarea id="c-body" spellcheck="true">' + esc(c.body) + "</textarea>" +
        '<footer><p class="error" id="c-error" role="alert"></p><span class="hint">' + (this.client?.kind === "remote" ? "Your bot asks you to approve before it sends." : "Demo Mode: nothing leaves your Mac.") + '</span><button type="submit" class="btn primary">' + icon("send") + "Send <kbd>" + MOD + "↵</kbd></button></footer></form>";
      $<HTMLFormElement>("#compose-form").onsubmit = (e) => { e.preventDefault(); this.send(); };
      $("#c-close").onclick = () => this.saveDraft();
    } else if (this.overlay === "settings") {
      const seg = (v: Theme, label: string, ic: string) => '<button class="seg' + (this.prefs.theme === v ? " on" : "") + '" data-theme="' + v + '">' + icon(ic) + label + "</button>";
      const glass = (v: Glass, label: string) => '<button class="seg' + (this.prefs.glass === v ? " on" : "") + '" data-glass="' + v + '">' + label + "</button>";
      const dens = (v: Prefs["density"], label: string) => '<button class="seg' + (this.prefs.density === v ? " on" : "") + '" data-density="' + v + '">' + label + "</button>";
      el.innerHTML =
        '<div class="sheet settings" role="dialog" aria-label="Settings"><header><b>Settings</b><button class="ghost icon-btn" id="s-close" aria-label="Close">' + icon("x") + "</button></header>" +
        '<h4>Appearance</h4><div class="segs" id="s-theme">' + seg("dark", "Dark", "moon") + seg("light", "Light", "sun") + seg("system", "System", "gear") + "</div>" +
        '<h4>Glass</h4><div class="segs" id="s-glass">' + glass("full", "Full") + glass("tinted", "Tinted") + glass("off", "Off") + "</div>" +
        '<p class="hint glass-hint">Full keeps the sidebar, toolbars and sheets glassy. Tinted makes them more opaque, and Off makes them solid. macOS Reduce Transparency also turns glass off.</p>' +
        '<h4>Density</h4><div class="segs" id="s-density">' + dens("comfortable", "Comfortable") + dens("compact", "Compact") + "</div>" +
        '<h4>Privacy</h4><div class="privacy-box"><button class="toggle-row" id="s-images" role="switch" aria-checked="' + this.prefs.showRemoteImages + '"><span><b>Load remote images</b><small>Show external images in HTML emails by default</small></span><i class="switch' + (this.prefs.showRemoteImages ? " on" : "") + '"></i></button></div>' +
        this.renderNotifySettings() +
        '<h4>Account</h4><div class="acct-row"><span>' + (this.client ? (this.client.kind === "demo" ? "Demo Mode — sample mail only" : "Connected to " + esc(hostOf(this.client.account))) : "Not connected") + "</span>" +
        (this.client ? '<button class="btn" id="s-signout">' + icon("logout") + (this.client.kind === "demo" ? "Exit Demo" : "Sign out") + "</button>" : "") + "</div>" +
        '<p class="hint">Credentials live in the macOS Keychain. Preferences stay on this Mac.</p></div>';
      $("#s-close").onclick = () => this.closeOverlay();
      $("#s-theme").onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-theme]"); if (b) this.setTheme(b.dataset.theme as Theme); };
      $("#s-glass").onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-glass]");
        if (!b) return;
        this.prefs.glass = b.dataset.glass as Glass;
        savePrefs(this.prefs);
        applyGlass(this.prefs.glass);
        this.renderOverlay();
      };
      $("#s-density").onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-density]");
        if (!b) return;
        this.prefs.density = b.dataset.density as Prefs["density"];
        savePrefs(this.prefs);
        const a = document.querySelector(".app");
        a?.classList.toggle("density-compact", this.prefs.density === "compact");
        a?.classList.toggle("density-comfortable", this.prefs.density !== "compact");
        this.renderRows();
        this.renderOverlay();
      };
      const imgSwitch = document.getElementById("s-images");
      if (imgSwitch) imgSwitch.onclick = () => {
        this.prefs.showRemoteImages = !this.prefs.showRemoteImages;
        this.imageOverrides.clear();
        savePrefs(this.prefs);
        this.renderReader();
        this.renderOverlay();
      };
      const ns = document.getElementById("s-notify");
      if (ns) ns.onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-n]");
        if (!b) return;
        const [k, v] = b.dataset.n!.split(":");
        if (k === "test") return this.testNotification();
        if (k === "simulate") { this.closeOverlay(); return this.simulateIncoming(); }
        if (k === "scope") return this.setNotify({ scope: v as NotifySettings["scope"] });
        if (k === "interval") return this.setNotify({ intervalSecs: +v });
        const key = k as "enabled" | "sound" | "major";
        this.setNotify({ [key]: !this.prefs.notify[key] });
      };
      const so = document.getElementById("s-signout");
      if (so) so.onclick = () => void this.signOut();
    } else if (this.overlay === "help") {
      const keys: [string, string][] = [
        ["J / K", "Next / previous"], ["C", "Compose"], ["R / A / F", "Reply / all / forward"], ["E", "Archive"], ["#", "Delete"], ["S", "Star"],
        ["U", "Mark unread"], ["B", "Snooze"], ["L", "Label"], ["!", "Spam"], ["/", "Search"], ["G then I/S/T/D/A", "Go to folder"],
        [MOD + "K", "Command palette"], ["⇧" + MOD + "L", "Toggle light / dark"], [MOD + ",", "Settings"], [MOD + "↵", "Send"], ["Esc", "Close / clear"],
      ];
      el.innerHTML = '<div class="sheet help" role="dialog" aria-label="Keyboard shortcuts"><header><b>Keyboard shortcuts</b><button class="ghost icon-btn" id="h-close" aria-label="Close">' + icon("x") + '</button></header><ul class="keys">' +
        keys.map(([k, l]) => "<li><span>" + esc(l) + "</span><kbd>" + esc(k) + "</kbd></li>").join("") + "</ul></div>";
      $("#h-close").onclick = () => this.closeOverlay();
    } else if (this.overlay === "snooze") {
      el.innerHTML = '<div class="sheet menu" role="dialog" aria-label="Snooze"><header><b>Snooze until…</b></header>' +
        snoozePresets().map((p, i) => '<button class="menu-item" data-at="' + p.at + '"><span>' + p.label + "</span><small>" + esc(new Date(p.at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })) + "</small><kbd>" + (i + 1) + "</kbd></button>").join("") + "</div>";
      el.querySelector(".menu")!.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-at]"); if (b) this.snoozeFor(+b.dataset.at!); });
    } else if (this.overlay === "label") {
      const t = this.thread();
      const labels = this.data?.labels ?? [];
      el.innerHTML = '<div class="sheet menu" role="dialog" aria-label="Label"><header><b>Label</b></header>' +
        (labels.length ? labels.map((l) => '<button class="menu-item" data-label="' + esc(l.id) + '"><i class="swatch sw-' + l.swatch + '"></i><span>' + esc(l.name) + "</span>" + (t?.labels.includes(l.id) ? "<small>✓</small>" : "") + "</button>").join("") : '<p class="hint">No labels yet. Create them on your server.</p>') + "</div>";
      el.querySelector(".menu")!.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-label]"); if (b) this.toggleLabel(b.dataset.label!); });
    }
  }

  renderNotifySettings(): string {
    const n = this.prefs.notify;
    const sw = (k: "enabled" | "sound" | "major", label: string, sub: string) =>
      '<button class="toggle-row" role="switch" aria-checked="' + n[k] + '" data-n="' + k + '"><span><b>' + label + "</b><small>" + sub + '</small></span><i class="switch' + (n[k] ? " on" : "") + '"></i></button>';
    const seg = (key: string, v: string, label: string, on: boolean) => '<button class="seg' + (on ? " on" : "") + '" data-n="' + key + ":" + v + '">' + label + "</button>";
    return '<h4>Notifications</h4><div id="s-notify" class="notify-box">' +
      sw("enabled", "New mail alerts", "Banner in Notification Center for every new message") +
      sw("sound", "Sound", "Play the alert sound") +
      sw("major", "Major alert", "Bounce the Dock icon until you look") +
      '<div class="segs">' + seg("scope", "primary", "Primary only", n.scope === "primary") + seg("scope", "inbox", "All Inbox", n.scope === "inbox") + "</div>" +
      (this.client?.kind === "remote" ? '<div class="segs">' + [3, 5, 10, 30].map((x) => seg("interval", String(x), x + "s", n.intervalSecs === x)).join("") + "</div>" +
        '<p class="hint">Checked directly against your server every ' + n.intervalSecs + "s (instantly when it pushes). No bot or agent is involved.</p>" : "") +
      '<div class="notify-actions"><button class="btn" data-n="test">' + icon("bell") + "Send Test Notification</button>" +
      (this.client?.kind === "demo" ? '<button class="btn" data-n="simulate">' + icon("mail") + "Simulate Incoming Email</button>" : "") + "</div></div>";
  }

  renderPaletteList(): void {
    const ul = document.getElementById("p-list");
    if (!ul) return;
    const items = this.filteredCommands();
    let group = "";
    ul.innerHTML = items.length
      ? items.map((c, i) => {
          const head = c.group !== group ? '<li class="p-group">' + esc((group = c.group)) + "</li>" : "";
          return head + '<li class="p-item' + (i === this.paletteIndex ? " on" : "") + '" data-i="' + i + '" role="option"><span>' + esc(c.title) + "</span>" + (c.keys ? "<kbd>" + esc(c.keys) + "</kbd>" : "") + "</li>";
        }).join("")
      : '<li class="p-empty">No matching commands</li>';
    ul.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }

  setBusy(on: boolean): void {
    document.getElementById("sync")?.classList.toggle("spin", on);
  }

  toast(text: string, undo?: () => void): void {
    const el = document.getElementById("toast");
    if (!el) return;
    el.innerHTML = "<span>" + esc(text) + "</span>" + (undo ? '<button class="link" id="undo">Undo</button>' : "");
    el.classList.add("show");
    if (undo) $("#undo").onclick = () => { el.classList.remove("show"); undo(); };
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove("show"), undo ? 6000 : 3200);
  }
}

type ServerUpdate = { notices: Notice[]; unread: number; title: string | null; body: string; major: boolean; sound: boolean };

// ───────────────────────── helpers
function stop(e: Event, fn: () => void): void {
  e.preventDefault();
  fn();
}

function applyLocal(t: Thread, kind: ActKind): Thread {
  switch (kind) {
    case "archive": return t.location === "inbox" ? { ...t, location: "archive", snoozeUntil: null } : t;
    case "trash": return { ...t, location: "trash" };
    case "spam": return { ...t, location: "spam" };
    case "inbox": return { ...t, location: "inbox", doneAt: null };
    case "star": return { ...t, starred: !t.starred };
    case "read": return { ...t, unread: false };
    case "unread": return { ...t, unread: true };
    case "mute": return { ...t, muted: true, location: "archive" };
    default: return t;
  }
}

function fromDraft(t: Thread, d: Draft): Compose {
  return { mode: d.mode, threadId: t.messages.length ? t.id : null, replyToId: d.replyToId, replyToMessageId: null, draftThreadId: t.messages.length ? null : t.id, from: d.from, to: d.to, cc: d.cc, subject: d.subject, body: d.body };
}

const fmt = (a: { name: string; email: string }) => (a.name ? a.name + " <" + a.email + ">" : a.email);

function stripSig(body: string, d: MailData | null): string {
  return d?.settings.signature ? body.replace(d.settings.signature, "") : body;
}

function folderName(f: FolderId, d: MailData): string {
  if (f.startsWith("label:")) return d.labels.find((l) => l.id === f.slice(6))?.name ?? "Label";
  if (f.startsWith("plus:")) return d.aliases.find((a) => a.tag === f.slice(5))?.name ?? f.slice(5);
  return SYSTEM_FOLDERS.find((x) => x.id === f)?.name ?? "Mail";
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function linkify(escaped: string): string {
  return escaped.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, (u) => '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + "</a>");
}

function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,head").forEach((n) => n.remove());
  return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

function prettyBytes(n: number): string {
  return n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : n >= 1e3 ? Math.round(n / 1e3) + " KB" : n + " B";
}

export function errorText(e: unknown): string {
  const s = e instanceof Error ? e.message : typeof e === "string" ? e : "Something went wrong.";
  return s.length > 200 ? s.slice(0, 200) + "…" : s;
}
