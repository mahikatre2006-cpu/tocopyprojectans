import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from "../src/utils/tokens.js";
import { ACCESS_SECRET, testEnv } from "./helpers.js";

const env = testEnv();
const user = { _id: "665f1c2e9b1d8a0012345678", displayName: "Maya" };

function codeOf(fn) {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  return null;
}

describe("access tokens", () => {
  it("round-trips identity and expires in 15 minutes", () => {
    const token = signAccessToken(user, env);
    expect(verifyAccessToken(token, env)).toEqual({ id: user._id, displayName: "Maya" });

    const { exp, iat } = jwt.decode(token);
    expect(exp - iat).toBe(15 * 60);
  });

  it("carries no role (roles are per board)", () => {
    const payload = jwt.decode(signAccessToken(user, env));
    expect(payload).not.toHaveProperty("role");
  });

  it("reports an expired token as TOKEN_EXPIRED", () => {
    const expired = jwt.sign({}, ACCESS_SECRET, { subject: "u1", expiresIn: -10 });
    expect(codeOf(() => verifyAccessToken(expired, env))).toBe("TOKEN_EXPIRED");
  });

  it("rejects a token signed with another secret", () => {
    const forged = jwt.sign({}, "x".repeat(40), { subject: "u1", expiresIn: 60 });
    expect(codeOf(() => verifyAccessToken(forged, env))).toBe("UNAUTHENTICATED");
  });

  it("rejects a tampered payload", () => {
    const [h, , s] = signAccessToken(user, env).split(".");
    const evil = Buffer.from(JSON.stringify({ sub: "someone-else", exp: 9999999999 })).toString(
      "base64url",
    );
    expect(codeOf(() => verifyAccessToken(`${h}.${evil}.${s}`, env))).toBe("UNAUTHENTICATED");
  });

  it('rejects an unsigned "alg: none" token', () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const none = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: "u1", exp: 9999999999 })}.`;
    expect(codeOf(() => verifyAccessToken(none, env))).toBe("UNAUTHENTICATED");
  });

  it("rejects a token signed with a different algorithm (HS512)", () => {
    const hs512 = jwt.sign({}, ACCESS_SECRET, { algorithm: "HS512", subject: "u1", expiresIn: 60 });
    expect(codeOf(() => verifyAccessToken(hs512, env))).toBe("UNAUTHENTICATED");
  });

  it("rejects a token without a subject and garbage input", () => {
    const noSub = jwt.sign({}, ACCESS_SECRET, { expiresIn: 60 });
    expect(codeOf(() => verifyAccessToken(noSub, env))).toBe("UNAUTHENTICATED");
    expect(codeOf(() => verifyAccessToken("not.a.jwt", env))).toBe("UNAUTHENTICATED");
  });
});

describe("refresh tokens", () => {
  it("are 256-bit random values, unique per call", () => {
    const a = generateRefreshToken();
    const b = generateRefreshToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes in base64url
    expect(a).not.toBe(b);
  });

  it("hash deterministically, differently per secret, and never equal the token", () => {
    const token = generateRefreshToken();
    const h1 = hashRefreshToken(token, "s".repeat(40));
    expect(hashRefreshToken(token, "s".repeat(40))).toBe(h1);
    expect(hashRefreshToken(token, "t".repeat(40))).not.toBe(h1);
    expect(h1).not.toContain(token);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });
});
