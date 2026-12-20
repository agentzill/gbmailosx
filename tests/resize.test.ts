import { describe, expect, it } from "vitest";
import { clampWidth } from "../src/resize";

describe("clampWidth", () => {
  it("keeps panes inside their usable range", () => {
    expect(clampWidth("sidebar", 40)).toBe(180);
    expect(clampWidth("sidebar", 999)).toBe(360);
    expect(clampWidth("list", 412.6)).toBe(413);
    expect(clampWidth("list", 5000)).toBe(640);
  });
});
