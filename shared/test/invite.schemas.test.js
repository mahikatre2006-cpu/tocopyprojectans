import { describe, expect, it } from "vitest";
import {
  changeRoleSchema,
  createInviteSchema,
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  inviteCodeSchema,
  isInviteCode,
  joinByCodeSchema,
  normalizeInviteCode,
} from "../src/index.js";

describe("normalizeInviteCode", () => {
  it("removes spaces and dashes and upper-cases", () => {
    expect(normalizeInviteCode("k7q2m-9xpa4")).toBe("K7Q2M9XPA4");
    expect(normalizeInviteCode("  K7Q2M 9XPA4 ")).toBe("K7Q2M9XPA4");
  });

  it("returns an empty string for anything that is not text", () => {
    expect(normalizeInviteCode(undefined)).toBe("");
    expect(normalizeInviteCode(null)).toBe("");
    expect(normalizeInviteCode(12345)).toBe("");
    expect(normalizeInviteCode({ $ne: "" })).toBe("");
  });
});

describe("isInviteCode", () => {
  it("accepts exactly 10 characters from the allowed alphabet", () => {
    expect(isInviteCode("K7Q2M9XPA4")).toBe(true);
    expect(isInviteCode("K7Q2M9XPA")).toBe(false); // 9 chars
    expect(isInviteCode("K7Q2M9XPA45")).toBe(false); // 11 chars
  });

  it("rejects characters that are easy to mix up (0, O, 1, I) and lower case", () => {
    expect(isInviteCode("K7Q2M9XPA0")).toBe(false);
    expect(isInviteCode("K7Q2M9XPAO")).toBe(false);
    expect(isInviteCode("K7Q2M9XPA1")).toBe(false);
    expect(isInviteCode("K7Q2M9XPAI")).toBe(false);
    expect(isInviteCode("k7q2m9xpa4")).toBe(false);
  });

  it("uses the configured length and alphabet", () => {
    expect(INVITE_CODE_LENGTH).toBe(10);
    expect(INVITE_CODE_ALPHABET).toHaveLength(32);
  });
});

describe("inviteCodeSchema / joinByCodeSchema", () => {
  it("cleans up a typed code before checking it", () => {
    expect(joinByCodeSchema.parse({ code: " k7q2m-9xpa4 " })).toEqual({ code: "K7Q2M9XPA4" });
  });

  it("rejects malformed codes with a helpful message", () => {
    const result = inviteCodeSchema.safeParse("short");
    expect(result.success).toBe(false);
    expect(result.error.issues[0].message).toMatch(/10 letters and numbers/);
    expect(joinByCodeSchema.safeParse({}).success).toBe(false);
    expect(joinByCodeSchema.safeParse({ code: { $ne: "" } }).success).toBe(false);
  });
});

describe("createInviteSchema", () => {
  it("defaults to 7 days and unlimited uses", () => {
    expect(createInviteSchema.parse({ role: "viewer" })).toEqual({
      role: "viewer",
      expiresInDays: 7,
      maxUses: null,
    });
  });

  it("accepts the offered expiry choices, including never (null)", () => {
    for (const days of [1, 7, 30, null]) {
      expect(createInviteSchema.parse({ role: "editor", expiresInDays: days }).expiresInDays).toBe(
        days,
      );
    }
  });

  it("rejects other expiry values", () => {
    for (const days of [0, 2, 365, "7", -1]) {
      expect(createInviteSchema.safeParse({ role: "editor", expiresInDays: days }).success).toBe(
        false,
      );
    }
  });

  it("never allows handing out the owner role (or any unknown role)", () => {
    expect(createInviteSchema.safeParse({ role: "owner" }).success).toBe(false);
    expect(createInviteSchema.safeParse({ role: "admin" }).success).toBe(false);
    expect(createInviteSchema.safeParse({}).success).toBe(false);
  });

  it("limits maxUses to a whole number from 1 to 1000", () => {
    const parse = (maxUses) => createInviteSchema.safeParse({ role: "viewer", maxUses }).success;
    expect(parse(1)).toBe(true);
    expect(parse(1000)).toBe(true);
    expect(parse(0)).toBe(false);
    expect(parse(1001)).toBe(false);
    expect(parse(2.5)).toBe(false);
    expect(parse("5")).toBe(false);
    expect(parse(null)).toBe(true);
  });

  it("drops fields a client must not set (boardId, code, useCount)", () => {
    const parsed = createInviteSchema.parse({
      role: "viewer",
      boardId: "x",
      code: "AAAAAAAAAA",
      useCount: -5,
    });
    expect(Object.keys(parsed).sort()).toEqual(["expiresInDays", "maxUses", "role"]);
  });
});

describe("changeRoleSchema", () => {
  it("accepts editor and viewer only", () => {
    expect(changeRoleSchema.safeParse({ role: "editor" }).success).toBe(true);
    expect(changeRoleSchema.safeParse({ role: "viewer" }).success).toBe(true);
    expect(changeRoleSchema.safeParse({ role: "owner" }).success).toBe(false);
    expect(changeRoleSchema.safeParse({}).success).toBe(false);
  });
});
