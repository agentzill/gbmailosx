import { describe, expect, it } from "vitest";
import { normalizeServer } from "../src/setup";

describe("normalizeServer", () => {
  it("rejects empty input, so there is never a default server", () => {
    expect(normalizeServer("")).toBeNull();
    expect(normalizeServer("   ")).toBeNull();
  });
  it("accepts https and returns the origin", () => {
    expect(normalizeServer("https://mail.example.com/inbox?x=1")).toBe("https://mail.example.com");
  });
  it("assumes https when the scheme is missing", () => {
    expect(normalizeServer("mail.example.com")).toBe("https://mail.example.com");
  });
  it("only allows plain http for localhost", () => {
    expect(normalizeServer("http://mail.example.com")).toBeNull();
    expect(normalizeServer("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeServer("localhost:3000")).toBe("http://localhost:3000");
  });
  it("rejects bare words and other schemes", () => {
    expect(normalizeServer("mailbox")).toBeNull();
    expect(normalizeServer("ftp://mail.example.com")).toBeNull();
  });
});
