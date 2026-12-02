import { describe, expect, it } from "vitest";
import {
  fieldErrors,
  loginSchema,
  passwordSchema,
  profileUpdateSchema,
  registerSchema,
} from "../src/index.js";

const valid = { email: "  Maya@Example.COM ", password: "hunter2hunter", displayName: " Maya " };

describe("registerSchema", () => {
  it("normalises email (trim + lowercase) and trims the display name", () => {
    const out = registerSchema.parse(valid);
    expect(out).toEqual({
      email: "maya@example.com",
      password: "hunter2hunter",
      displayName: "Maya",
    });
  });

  it("rejects an invalid email", () => {
    expect(registerSchema.safeParse({ ...valid, email: "not-an-email" }).success).toBe(false);
  });

  it("enforces the password policy: 8-128 chars, a letter and a number", () => {
    expect(passwordSchema.safeParse("short1").success).toBe(false);
    expect(passwordSchema.safeParse("allletters").success).toBe(false);
    expect(passwordSchema.safeParse("12345678").success).toBe(false);
    expect(passwordSchema.safeParse("goodpass1").success).toBe(true);
    expect(passwordSchema.safeParse("a1".repeat(65)).success).toBe(false); // 130 chars
  });

  it("measures display name length in code points", () => {
    expect(registerSchema.safeParse({ ...valid, displayName: "A" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, displayName: "🙂🙂" }).success).toBe(true);
    expect(registerSchema.safeParse({ ...valid, displayName: "🙂".repeat(40) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...valid, displayName: "🙂".repeat(41) }).success).toBe(
      false,
    );
  });

  it("strips unknown fields (no mass-assignment)", () => {
    const out = registerSchema.parse({ ...valid, role: "owner", _id: "x" });
    expect(out).not.toHaveProperty("role");
    expect(out).not.toHaveProperty("_id");
  });
});

describe("loginSchema", () => {
  it("does not apply the password policy", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
  });
  it("requires a password", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });
});

describe("profileUpdateSchema", () => {
  it("rejects an empty update", () => {
    expect(profileUpdateSchema.safeParse({}).success).toBe(false);
  });
  it("accepts a display name alone", () => {
    expect(profileUpdateSchema.safeParse({ displayName: "New Name" }).success).toBe(true);
  });
  it("requires the current password to set a new one", () => {
    const r = profileUpdateSchema.safeParse({ newPassword: "brandnew123" });
    expect(r.success).toBe(false);
    expect(fieldErrors(r.error).currentPassword).toMatch(/current password/i);
  });
  it("applies the password policy to the new password", () => {
    expect(
      profileUpdateSchema.safeParse({ currentPassword: "old", newPassword: "weak" }).success,
    ).toBe(false);
  });
});

describe("fieldErrors", () => {
  it("maps issues to the first message per field", () => {
    const r = registerSchema.safeParse({ email: "x", password: "y", displayName: "" });
    const errors = fieldErrors(r.error);
    expect(Object.keys(errors).sort()).toEqual(["displayName", "email", "password"]);
  });
});
