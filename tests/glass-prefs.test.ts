import { describe, expect, it } from "vitest";
import { applyGlass, loadPrefs, readGlass, savePrefs } from "../src/prefs";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("glass preference", () => {
  it("defaults to full glass, including for saved prefs from before the setting existed", () => {
    expect(loadPrefs(mem()).glass).toBe("full");
    const s = mem();
    s.setItem("prefs:v1", JSON.stringify({ theme: "light" }));
    expect(loadPrefs(s).glass).toBe("full");
  });

  it("round-trips tinted and off, and falls back to full for unknown values", () => {
    const s = mem();
    savePrefs({ ...loadPrefs(s), glass: "tinted" }, s);
    expect(loadPrefs(s).glass).toBe("tinted");
    savePrefs({ ...loadPrefs(s), glass: "off" }, s);
    expect(loadPrefs(s).glass).toBe("off");
    expect(readGlass("frosted")).toBe("full");
    expect(readGlass(undefined)).toBe("full");
  });

  it("applies exactly one glass class to the root element", () => {
    const classes = new Set<string>(["dark", "glass-full"]);
    const root = {
      classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) },
      dataset: {} as Record<string, string>,
    } as unknown as HTMLElement;
    applyGlass("off", root);
    expect([...classes].sort()).toEqual(["dark", "glass-off"]);
    expect(root.dataset.glass).toBe("off");
    applyGlass("tinted", root);
    expect([...classes].sort()).toEqual(["dark", "glass-tinted"]);
  });
});
