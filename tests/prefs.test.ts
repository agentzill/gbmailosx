import { describe, expect, it } from "vitest";
import { loadPrefs, resolveTheme, savePrefs } from "../src/prefs";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("prefs", () => {
  it("defaults to dark mode on first launch", () => {
    expect(loadPrefs(mem()).theme).toBe("dark");
  });

  it("round-trips the theme switch", () => {
    const s = mem();
    savePrefs({ ...loadPrefs(s), theme: "light" }, s);
    expect(loadPrefs(s).theme).toBe("light");
  });

  it("ignores corrupt storage", () => {
    expect(loadPrefs({ getItem: () => "{nope" }).theme).toBe("dark");
    expect(loadPrefs({ getItem: () => JSON.stringify({ theme: "neon" }) }).theme).toBe("dark");
  });

  it("resolves system theme", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
  });
});
