import { applyTheme, loadPrefs } from "./prefs";
import { inTauri } from "./env";

// Runs before first paint so the window never flashes the wrong theme.
const q = new URLSearchParams(location.search);
const t = q.get("theme");
applyTheme(t === "light" || t === "dark" ? t : loadPrefs().theme);
// Desktop: transparent window so the sidebar picks up native vibrancy.
// Browser preview: optional window chrome for docs screenshots.
document.documentElement.classList.toggle("tauri", inTauri());
document.documentElement.classList.toggle("framed", !inTauri() && q.has("frame"));
