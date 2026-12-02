import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "../src/utils/cursor.js";

const ID = "665f1c2e9b1d8a0012345678";

function errorOf(fn) {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return null;
}

describe("cursor", () => {
  it("round-trips the time and the id", () => {
    const openedAt = new Date("2026-10-02T10:30:00.123Z");
    const decoded = decodeCursor(encodeCursor({ openedAt, id: ID }));

    expect(decoded.openedAt.getTime()).toBe(openedAt.getTime());
    expect(decoded.id).toBe(ID);
  });

  it("is a single URL-safe string (safe to put in a query string)", () => {
    const cursor = encodeCursor({ openedAt: new Date(), id: ID });
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ["garbage", "not-a-cursor"],
    ["empty", ""],
    ["valid base64 but not JSON", Buffer.from("hello").toString("base64url")],
    ["JSON without fields", Buffer.from("{}").toString("base64url")],
    ["bad id", Buffer.from(JSON.stringify({ t: 1, id: "nope" })).toString("base64url")],
    ["bad time", Buffer.from(JSON.stringify({ t: "x", id: ID })).toString("base64url")],
    [
      "an injection attempt in the id",
      Buffer.from(JSON.stringify({ t: 1, id: { $gt: "" } })).toString("base64url"),
    ],
    ["not even text", undefined],
  ])("rejects %s with a 400 error", (name, text) => {
    const err = errorOf(() => decodeCursor(text));

    expect(err).not.toBeNull();
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.details[0].path).toBe("cursor");
  });
});
