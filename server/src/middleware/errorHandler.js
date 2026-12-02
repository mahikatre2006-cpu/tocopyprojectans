import { ZodError } from "zod";
import { AppError, errorBody } from "../utils/errors.js";
import { hideInviteCode } from "../utils/redactUrl.js";

export function notFoundHandler(req, res) {
  // originalUrl keeps the mount prefix (req.path would drop "/api" when mounted under it).
  const path = req.originalUrl.split("?")[0];
  res.status(404).json(errorBody("NOT_FOUND", `Route ${req.method} ${path} not found.`));
}

/** Central error handler: maps known errors to the standard shape, hides internals for the rest. */
export function createErrorHandler(logger) {
  // Express identifies error middleware by its 4 arguments, so `next` must stay in the signature.
  return function errorHandler(err, req, res, next) {
    if (res.headersSent) return next(err);

    if (err instanceof AppError) {
      return res.status(err.status).json(errorBody(err.code, err.message, err.details));
    }

    if (err instanceof ZodError) {
      // One message per field (the first), so clients can show it inline without duplicates.
      const seen = new Set();
      const details = [];
      for (const issue of err.issues) {
        const path = issue.path.join(".");
        if (seen.has(path)) continue;
        seen.add(path);
        details.push({ path, message: issue.message });
      }
      return res.status(400).json(errorBody("VALIDATION_ERROR", "Invalid request.", details));
    }

    // body-parser errors
    if (err?.type === "entity.too.large") {
      return res.status(413).json(errorBody("PAYLOAD_TOO_LARGE", "Request body is too large."));
    }
    if (err?.type === "entity.parse.failed" || err?.type === "encoding.unsupported") {
      return res.status(400).json(errorBody("VALIDATION_ERROR", "Request body is not valid JSON."));
    }

    logger.error(
      { err, method: req.method, url: hideInviteCode(req.originalUrl) },
      "Unhandled error",
    );
    return res.status(500).json(errorBody("INTERNAL", "Something went wrong. Please try again."));
  };
}
