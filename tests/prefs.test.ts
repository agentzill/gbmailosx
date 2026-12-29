import { describe, expect, it } from "vitest";
import { loadPrefs, resolveTheme, savePrefs } from "../src/prefs";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("prefs", () => {
  it("defaults to dark mode and showing remote images on first launch", () => {
    const prefs = loadPrefs(mem());
    expect(prefs.theme).toBe("dark");
    expect(prefs.showRemoteImages).toBe(true);
  });

  it("defaults showRemoteImages to true for existing saved prefs without that field", () => {
    const s = mem();
    s.setItem("prefs:v1", JSON.stringify({ theme: "light", density: "compact" }));
    const prefs = loadPrefs(s);
    expect(prefs.theme).toBe("light");
    expect(prefs.showRemoteImages).toBe(true);
  });

  it("round-trips the theme and remote-image switches", () => {
    const s = mem();
    savePrefs({ ...loadPrefs(s), theme: "light", showRemoteImages: false }, s);
    expect(loadPrefs(s).theme).toBe("light");
    expect(loadPrefs(s).showRemoteImages).toBe(false);
    savePrefs({ ...loadPrefs(s), showRemoteImages: true }, s);
    expect(loadPrefs(s).showRemoteImages).toBe(true);
  });

  it("ignores corrupt storage", () => {
    expect(loadPrefs({ getItem: () => "{nope" }).theme).toBe("dark");
    expect(loadPrefs({ getItem: () => "{nope" }).showRemoteImages).toBe(true);
    expect(loadPrefs({ getItem: () => JSON.stringify({ theme: "neon", showRemoteImages: "yes" }) }).showRemoteImages).toBe(true);
  });

  it("resolves system theme", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
  });
});
