import { NOTIFY_DEFAULTS, type NotifySettings } from "./notify";

export type Theme = "dark" | "light" | "system";
/** Glass strength for the sidebar, toolbars and overlays: full glass, a more opaque tint, or solid. */
export type Glass = "full" | "tinted" | "off";
export const GLASS_LEVELS: Glass[] = ["full", "tinted", "off"];
export type Prefs = {
  theme: Theme;
  mode: "demo" | "remote" | null;
  server: string | null;
  density: "comfortable" | "compact";
  showRemoteImages: boolean;
  glass: Glass;
  notify: NotifySettings;
};

const KEY = "prefs:v1";
export const DEFAULTS: Prefs = {
  theme: "dark",
  mode: null,
  server: null,
  density: "comfortable",
  showRemoteImages: true,
  glass: "full",
  notify: { ...NOTIFY_DEFAULTS },
};

export function loadPrefs(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): Prefs {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return { ...DEFAULTS, notify: { ...NOTIFY_DEFAULTS } };
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      theme: p.theme === "light" || p.theme === "system" ? p.theme : "dark",
      mode: p.mode === "demo" || p.mode === "remote" ? p.mode : null,
      server: typeof p.server === "string" ? p.server : null,
      density: p.density === "compact" ? "compact" : "comfortable",
      showRemoteImages: typeof p.showRemoteImages === "boolean" ? p.showRemoteImages : true,
      glass: readGlass(p.glass),
      notify: readNotify(p.notify),
    };
  } catch {
    return { ...DEFAULTS, notify: { ...NOTIFY_DEFAULTS } };
  }
}

export function readGlass(v: unknown): Glass {
  return v === "tinted" || v === "off" ? v : "full";
}

/** Apply the glass preference as a class on <html> so CSS can pick the matching material. */
export function applyGlass(g: Glass, root: HTMLElement = document.documentElement): void {
  const glass = readGlass(g);
  for (const level of GLASS_LEVELS) root.classList.toggle("glass-" + level, level === glass);
  root.dataset.glass = glass;
}

function readNotify(n: Partial<NotifySettings> | undefined): NotifySettings {
  const d = NOTIFY_DEFAULTS;
  const bool = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  const secs = typeof n?.intervalSecs === "number" && n.intervalSecs >= 3 && n.intervalSecs <= 300 ? Math.round(n.intervalSecs) : d.intervalSecs;
  return { enabled: bool(n?.enabled, d.enabled), sound: bool(n?.sound, d.sound), major: bool(n?.major, d.major), scope: n?.scope === "primary" ? "primary" : "inbox", intervalSecs: secs };
}

export function savePrefs(p: Prefs, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or disabled: preferences stay in memory */
  }
}

export function resolveTheme(t: Theme, prefersDark: boolean): "dark" | "light" {
  return t === "system" ? (prefersDark ? "dark" : "light") : t;
}

export function applyTheme(t: Theme): void {
  const dark = resolveTheme(t, matchMedia("(prefers-color-scheme: dark)").matches) === "dark";
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.classList.toggle("light", !dark);
  root.style.colorScheme = dark ? "dark" : "light";
}
