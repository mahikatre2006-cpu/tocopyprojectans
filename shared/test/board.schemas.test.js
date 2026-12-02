import { describe, expect, it } from "vitest";
import { createBoardSchema, isObjectId, renameBoardSchema } from "../src/index.js";

describe("createBoardSchema", () => {
  it("trims the name", () => {
    expect(createBoardSchema.parse({ name: "  Sprint planning  " })).toEqual({
      name: "Sprint planning",
    });
  });

  it("treats a missing, empty or blank name as 'no name given'", () => {
    expect(createBoardSchema.parse({}).name).toBeUndefined();
    expect(createBoardSchema.parse({ name: "" }).name).toBeUndefined();
    expect(createBoardSchema.parse({ name: "   " }).name).toBeUndefined();
  });

  it("rejects a name longer than 80 characters (counted in code points)", () => {
    expect(createBoardSchema.safeParse({ name: "a".repeat(81) }).success).toBe(false);
    expect(createBoardSchema.safeParse({ name: "a".repeat(80) }).success).toBe(true);
    expect(createBoardSchema.safeParse({ name: "🙂".repeat(80) }).success).toBe(true);
  });

  it("rejects a name that is not a string", () => {
    expect(createBoardSchema.safeParse({ name: 42 }).success).toBe(false);
    expect(createBoardSchema.safeParse({ name: { $ne: "" } }).success).toBe(false);
  });

  it("drops fields a client must not set (e.g. ownerId)", () => {
    const parsed = createBoardSchema.parse({ name: "Ok", ownerId: "someone", role: "owner" });
    expect(parsed).toEqual({ name: "Ok" });
  });
});

describe("renameBoardSchema", () => {
  it("requires a real name", () => {
    expect(renameBoardSchema.safeParse({}).success).toBe(false);
    expect(renameBoardSchema.safeParse({ name: "" }).success).toBe(false);
    expect(renameBoardSchema.safeParse({ name: "   " }).success).toBe(false);
  });

  it("trims and accepts a valid name", () => {
    expect(renameBoardSchema.parse({ name: " New name " })).toEqual({ name: "New name" });
  });
});

describe("isObjectId", () => {
  it("accepts 24 hex characters only", () => {
    expect(isObjectId("665f1c2e9b1d8a0012345678")).toBe(true);
    expect(isObjectId("665F1C2E9B1D8A0012345678")).toBe(true);
    expect(isObjectId("665f1c2e9b1d8a001234567")).toBe(false); // 23 chars
    expect(isObjectId("665f1c2e9b1d8a00123456789")).toBe(false); // 25 chars
    expect(isObjectId("zzzf1c2e9b1d8a0012345678")).toBe(false);
    expect(isObjectId("../etc/passwd")).toBe(false);
    expect(isObjectId(undefined)).toBe(false);
    expect(isObjectId({ $gt: "" })).toBe(false);
  });
});
