import { AppError } from "../utils/errors.js";

/** Answer 503 immediately when the database is not connected, instead of letting queries hang. */
export function createRequireDb(getDbStatus) {
  return function requireDb(req, res, next) {
    return getDbStatus() === "up" ? next() : next(AppError.dbUnavailable());
  };
}

/**
 * Defence in depth for cookie-authenticated endpoints (/auth/refresh, /auth/logout): if the browser
 * sends an Origin header it must be one of ours. (The cookie is also SameSite=Strict.)
 */
export function createRequireAllowedOrigin(env) {
  return function requireAllowedOrigin(req, res, next) {
    const origin = req.get("origin");
    if (origin && !env.CLIENT_ORIGINS.includes(origin)) {
      return next(AppError.forbidden("Request origin is not allowed."));
    }
    return next();
  };
}
