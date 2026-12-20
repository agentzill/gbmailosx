import { applyTheme, loadPrefs } from "./prefs";

// Runs before first paint so the window never flashes the wrong theme.
const q = new URLSearchParams(location.search).get("theme");
applyTheme(q === "light" || q === "dark" ? q : loadPrefs().theme);
