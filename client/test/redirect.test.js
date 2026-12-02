import { describe, expect, it } from "vitest";
import { safeNext } from "../src/lib/redirect.js";

describe("safeNext", () => {
  it("allows in-app paths, with query strings", () => {
    expect(safeNext("/join/ABCDE12345")).toBe("/join/ABCDE12345");
    expect(safeNext("/board/66f1?tab=share")).toBe("/board/66f1?tab=share");
  });

  it("falls back to /boards when absent or empty", () => {
    expect(safeNext(null)).toBe("/boards");
    expect(safeNext(undefined)).toBe("/boards");
    expect(safeNext("")).toBe("/boards");
  });

  it.each([
    "https://evil.example",
    "http://evil.example/boards",
    "//evil.example",
    "///evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "boards",
    "/boards\n/x",
    "/ok\u0000",
  ])("rejects open-redirect attempt %j", (value) => {
    expect(safeNext(value)).toBe("/boards");
  });

  it("does not bounce back to the auth pages", () => {
    expect(safeNext("/login")).toBe("/boards");
    expect(safeNext("/register?next=/x")).toBe("/boards");
    expect(safeNext("/loginfoo")).toBe("/loginfoo"); // only the real routes are excluded
  });

  it("honours a custom fallback and rejects absurdly long values", () => {
    expect(safeNext("//x", "/home")).toBe("/home");
    expect(safeNext("/" + "a".repeat(3000))).toBe("/boards");
  });

  it("rejects non-strings", () => {
    expect(safeNext({ toString: () => "/x" })).toBe("/boards");
    expect(safeNext(["/x"])).toBe("/boards");
  });
});
