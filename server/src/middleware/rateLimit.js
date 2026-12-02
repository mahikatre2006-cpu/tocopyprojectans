import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { errorBody } from "../utils/errors.js";

const MINUTE = 60 * 1000;

/** PRD M1-09 / S-11. `authIp` is an extra per-IP cap so rotating emails cannot dodge `auth`. */
export const DEFAULT_LIMITS = Object.freeze({
  auth: { windowMs: 15 * MINUTE, limit: 10 }, // login/register per IP + email
  authIp: { windowMs: 15 * MINUTE, limit: 50 }, // login/register per IP
  refresh: { windowMs: 15 * MINUTE, limit: 60 }, // refresh per IP
  api: { windowMs: MINUTE, limit: 300 }, // everything else per IP
  boardCreate: { windowMs: 60 * MINUTE, limit: 30 }, // new boards per signed-in user
  join: { windowMs: 10 * MINUTE, limit: 20 }, // invite previews + joins per signed-in user
});

/** The same limits, each allowing `multiplier` times as many requests (1 = unchanged). */
export function scaleLimits(limits, multiplier) {
  return Object.fromEntries(
    Object.entries(limits).map(([name, value]) => [
      name,
      { ...value, limit: value.limit * multiplier },
    ]),
  );
}

const ip = (req) => ipKeyGenerator(req.ip ?? "unknown");

/**
 * In-memory counters: correct for a single Node instance (the target for this release).
 * A multi-instance deployment would swap in a shared store (e.g. Redis).
 */
export function createRateLimiters(limits = DEFAULT_LIMITS) {
  const base = {
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json(errorBody("RATE_LIMITED", "Too many requests. Please try again later.")),
  };

  return {
    auth: rateLimit({
      ...base,
      ...limits.auth,
      keyGenerator: (req) =>
        `${ip(req)}|${String(req.body?.email ?? "")
          .trim()
          .toLowerCase()
          .slice(0, 254)}`,
    }),
    authIp: rateLimit({ ...base, ...limits.authIp, keyGenerator: ip }),
    refresh: rateLimit({ ...base, ...limits.refresh, keyGenerator: ip }),
    api: rateLimit({ ...base, ...limits.api, keyGenerator: ip }),
    // These two run after the user is authenticated, so they count per user (falling back to IP).
    boardCreate: rateLimit({
      ...base,
      ...limits.boardCreate,
      keyGenerator: (req) => req.user?.id ?? ip(req),
    }),
    join: rateLimit({
      ...base,
      ...limits.join,
      keyGenerator: (req) => req.user?.id ?? ip(req),
    }),
  };
}
