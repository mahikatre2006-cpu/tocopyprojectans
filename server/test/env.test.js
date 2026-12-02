import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "../src/config/env.js";

const SECRET_A = "a".repeat(32);
const SECRET_B = "b".repeat(32);
const URI = "mongodb+srv://user:pw@cluster.example.mongodb.net/boardly";
const complete = { MONGODB_URI: URI, JWT_ACCESS_SECRET: SECRET_A, JWT_REFRESH_SECRET: SECRET_B };

describe("loadEnv", () => {
  it("applies defaults when the required values are present", () => {
    const env = loadEnv(complete);
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(4000);
    expect(env.CLIENT_ORIGINS).toEqual(["http://localhost:5173"]);
    expect(env.ACCESS_TOKEN_TTL).toBe("15m");
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.BCRYPT_COST).toBe(12);
  });

  it("requires the database and both JWT secrets outside tests (from M1)", () => {
    let message = "";
    try {
      loadEnv({});
    } catch (err) {
      message = err.message;
    }
    expect(message).toMatch(/MONGODB_URI: is required/);
    expect(message).toMatch(/JWT_ACCESS_SECRET: is required/);
    expect(message).toMatch(/JWT_REFRESH_SECRET: is required/);
  });

  it("does not require them in the test environment", () => {
    expect(() => loadEnv({ NODE_ENV: "test" })).not.toThrow();
  });

  it("treats blank values (copied from .env.example) as unset", () => {
    const env = loadEnv({ ...complete, PORT: "", COOKIE_SECURE: "", BCRYPT_COST: "" });
    expect(env.PORT).toBe(4000);
    expect(env.BCRYPT_COST).toBe(12);
    expect(() => loadEnv({ ...complete, MONGODB_URI: "" })).toThrow(/MONGODB_URI/);
  });

  it("parses numbers, booleans and a comma-separated origin list", () => {
    const env = loadEnv({
      ...complete,
      PORT: "5050",
      COOKIE_SECURE: "TRUE",
      CLIENT_ORIGIN: "http://localhost:5173/, https://boardly.example.com",
    });
    expect(env.PORT).toBe(5050);
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.CLIENT_ORIGINS).toEqual(["http://localhost:5173", "https://boardly.example.com"]);
  });

  it("rejects an invalid port with a readable message", () => {
    expect(() => loadEnv({ ...complete, PORT: "99999" })).toThrow(EnvError);
    expect(() => loadEnv({ ...complete, PORT: "abc" })).toThrow(/PORT/);
  });

  it("rejects secrets shorter than 32 characters", () => {
    expect(() => loadEnv({ ...complete, JWT_ACCESS_SECRET: "short" })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it("rejects identical access and refresh secrets", () => {
    expect(() => loadEnv({ ...complete, JWT_REFRESH_SECRET: SECRET_A })).toThrow(
      /different from JWT_ACCESS_SECRET/,
    );
  });

  it("rejects a weak bcrypt cost in production only", () => {
    expect(() => loadEnv({ ...complete, NODE_ENV: "production", BCRYPT_COST: "4" })).toThrow(
      /BCRYPT_COST/,
    );
    expect(() => loadEnv({ ...complete, BCRYPT_COST: "4" })).not.toThrow();
  });

  describe("production settings are checked at boot (M14-03)", () => {
    const production = {
      ...complete,
      NODE_ENV: "production",
      COOKIE_SECURE: "true",
      CLIENT_ORIGIN: "https://boardly.example.com",
    };

    it("accepts a correct production setup", () => {
      expect(() => loadEnv(production)).not.toThrow();
    });

    it("refuses loosened rate limits in production, and allows them elsewhere", () => {
      expect(() => loadEnv({ ...production, RATE_LIMIT_MULTIPLIER: "50" })).toThrow(
        /RATE_LIMIT_MULTIPLIER/,
      );
      expect(loadEnv({ ...complete, RATE_LIMIT_MULTIPLIER: "50" }).RATE_LIMIT_MULTIPLIER).toBe(50);
      expect(loadEnv(complete).RATE_LIMIT_MULTIPLIER).toBe(1);
    });

    it("refuses a login cookie that could travel over plain HTTP", () => {
      expect(() => loadEnv({ ...production, COOKIE_SECURE: "false" })).toThrow(/COOKIE_SECURE/);
      expect(() => loadEnv({ ...production, COOKIE_SECURE: "" })).toThrow(/COOKIE_SECURE/);
    });

    it("refuses an allowed website address that is not https", () => {
      expect(() => loadEnv({ ...production, CLIENT_ORIGIN: "http://boardly.example.com" })).toThrow(
        /CLIENT_ORIGIN/,
      );
      expect(() =>
        loadEnv({ ...production, CLIENT_ORIGIN: "https://a.example.com, http://localhost:5173" }),
      ).toThrow(/CLIENT_ORIGIN/);
    });

    it("leaves development alone", () => {
      expect(() => loadEnv(complete)).not.toThrow();
    });
  });

  it("returns a frozen object", () => {
    expect(Object.isFrozen(loadEnv(complete))).toBe(true);
  });
});
