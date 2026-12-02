import { createHmac, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { AppError } from "./errors.js";

const ALGORITHM = "HS256";

/** Short-lived access JWT. Carries identity only - roles are per board and checked server-side. */
export function signAccessToken(user, env) {
  return jwt.sign({ name: user.displayName }, env.JWT_ACCESS_SECRET, {
    algorithm: ALGORITHM,
    expiresIn: env.ACCESS_TOKEN_TTL,
    subject: String(user._id ?? user.id),
  });
}

/**
 * Verify an access token. Algorithm is pinned (rejects "none" and algorithm-confusion tokens).
 * Throws AppError: TOKEN_EXPIRED (client should refresh) or UNAUTHENTICATED.
 */
export function verifyAccessToken(token, env) {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: [ALGORITHM] });
    if (typeof payload.sub !== "string" || !payload.sub) throw new Error("missing subject");
    return { id: payload.sub, displayName: payload.name };
  } catch (err) {
    if (err?.name === "TokenExpiredError") {
      throw new AppError(401, "TOKEN_EXPIRED", "Access token expired.");
    }
    throw new AppError(401, "UNAUTHENTICATED", "Authentication required.");
  }
}

/** Opaque 256-bit random refresh token (base64url). */
export function generateRefreshToken() {
  return randomBytes(32).toString("base64url");
}

/** Keyed hash (HMAC-SHA256 with JWT_REFRESH_SECRET): a leaked database alone cannot be used to forge lookups. */
export function hashRefreshToken(token, secret) {
  return createHmac("sha256", secret).update(token).digest("hex");
}
