import { loadEnv } from "../src/config/env.js";
import { createLogger } from "../src/utils/logger.js";

export const ACCESS_SECRET = "a".repeat(40);
export const REFRESH_SECRET = "r".repeat(40);

/** Environment for tests: explicit secrets, cheap bcrypt, silent logger. */
export function testEnv(overrides = {}) {
  return loadEnv({
    NODE_ENV: "test",
    CLIENT_ORIGIN: "http://localhost:5173",
    JWT_ACCESS_SECRET: ACCESS_SECRET,
    JWT_REFRESH_SECRET: REFRESH_SECRET,
    BCRYPT_COST: "4",
    ...overrides,
  });
}

export function testLogger(env = testEnv()) {
  return createLogger(env);
}

/** Rate limits high enough to never interfere unless a test lowers them on purpose. */
export const HIGH_LIMITS = Object.freeze({
  auth: { windowMs: 60_000, limit: 10_000 },
  authIp: { windowMs: 60_000, limit: 10_000 },
  refresh: { windowMs: 60_000, limit: 10_000 },
  api: { windowMs: 60_000, limit: 10_000 },
  boardCreate: { windowMs: 60_000, limit: 10_000 },
  join: { windowMs: 60_000, limit: 10_000 },
});

/** Value of a named cookie from a supertest response (undefined when not set). */
export function cookieValue(res, name) {
  const header = (res.headers["set-cookie"] ?? []).find((c) => c.startsWith(`${name}=`));
  return header ? header.split(";")[0].slice(name.length + 1) : undefined;
}

export function rawSetCookie(res, name) {
  return (res.headers["set-cookie"] ?? []).find((c) => c.startsWith(`${name}=`));
}
