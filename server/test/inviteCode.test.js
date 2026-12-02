import { describe, expect, it } from "vitest";
import { INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH, joinByCodeSchema } from "@boardly/shared";
import { generateInviteCode } from "../src/utils/inviteCode.js";

describe("generateInviteCode", () => {
  it("makes a code of the right length from the allowed letters and numbers only", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateInviteCode();
      expect(code).toHaveLength(INVITE_CODE_LENGTH);
      expect([...code].every((char) => INVITE_CODE_ALPHABET.includes(char))).toBe(true);
    }
  });

  it("never uses the look-alike characters 0, O, 1 and I", () => {
    const seen = new Set(Array.from({ length: 300 }, generateInviteCode).join(""));
    for (const bad of ["0", "O", "1", "I"]) expect(seen.has(bad)).toBe(false);
  });

  it("does not repeat (a thousand codes are a thousand different codes)", () => {
    const codes = new Set(Array.from({ length: 1000 }, generateInviteCode));
    expect(codes.size).toBe(1000);
  });

  it("uses every symbol of the alphabet, so none is left out by mistake", () => {
    const seen = new Set(Array.from({ length: 2000 }, generateInviteCode).join(""));
    expect(seen.size).toBe(INVITE_CODE_ALPHABET.length);
  });

  it("makes codes the join form accepts", () => {
    expect(joinByCodeSchema.safeParse({ code: generateInviteCode() }).success).toBe(true);
  });
});
