import { AppError } from "../utils/errors.js";
import { verifyAccessToken } from "../utils/tokens.js";

/** Reads `Authorization: Bearer <access JWT>` and sets req.user = { id, displayName }. */
export function createAuthenticate(env) {
  return function authenticate(req, res, next) {
    const [scheme, token] = (req.get("authorization") ?? "").split(" ");
    if (scheme?.toLowerCase() !== "bearer" || !token) return next(AppError.unauthenticated());

    try {
      req.user = verifyAccessToken(token, env);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
