// Drag-to-resize for the sidebar and message list. Widths live in CSS custom
// properties on <html>, so resizing never re-renders anything.
const KEY = "layout:v1";
type Pane = "sidebar" | "list";
const LIMITS: Record<Pane, [number, number]> = { sidebar: [180, 360], list: [280, 640] };
const VAR: Record<Pane, string> = { sidebar: "--sidebar-w", list: "--list-w" };

function load(): Partial<Record<Pane, number>> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Record<Pane, number>>;
  } catch {
    return {};
  }
}

export function clampWidth(pane: Pane, px: number): number {
  const [lo, hi] = LIMITS[pane];
  return Math.round(Math.min(hi, Math.max(lo, px)));
}

/** Applies saved widths and wires every [data-resize] handle under root. */
export function initResize(root: HTMLElement): void {
  const saved = load();
  const style = document.documentElement.style;
  for (const p of Object.keys(VAR) as Pane[]) {
    const w = saved[p];
    if (typeof w === "number") style.setProperty(VAR[p], clampWidth(p, w) + "px");
  }
  root.addEventListener("pointerdown", (e) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-resize]");
    if (!handle) return;
    const pane = handle.dataset.resize as Pane;
    const box = handle.parentElement;
    if (!box || !(pane in VAR)) return;
    e.preventDefault();
    const left = box.getBoundingClientRect().left;
    const scale = box.getBoundingClientRect().width / box.offsetWidth || 1;
    handle.setPointerCapture(e.pointerId);
    document.documentElement.classList.add("resizing");
    const move = (ev: PointerEvent) => style.setProperty(VAR[pane], clampWidth(pane, (ev.clientX - left) / scale) + "px");
    const up = () => {
      handle.removeEventListener("pointermove", move);
      document.documentElement.classList.remove("resizing");
      const next = { ...load(), [pane]: parseFloat(style.getPropertyValue(VAR[pane])) };
      localStorage.setItem(KEY, JSON.stringify(next));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  });
  // Double-click a handle to return to the fluid default.
  root.addEventListener("dblclick", (e) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-resize]");
    if (!handle) return;
    const pane = handle.dataset.resize as Pane;
    style.removeProperty(VAR[pane]);
    const next = load();
    delete next[pane];
    localStorage.setItem(KEY, JSON.stringify(next));
  });
}
