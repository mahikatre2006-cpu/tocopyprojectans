/** Operational error carrying an HTTP status and a stable machine-readable code (PRD §10.1). */
export class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message = "Invalid request.", details = []) {
    return new AppError(400, "VALIDATION_ERROR", message, details);
  }
  static unauthenticated(message = "Authentication required.") {
    return new AppError(401, "UNAUTHENTICATED", message);
  }
  static forbidden(message = "You do not have permission to do that.") {
    return new AppError(403, "FORBIDDEN", message);
  }
  static notFound(message = "Not found.") {
    return new AppError(404, "NOT_FOUND", message);
  }
  static dbUnavailable() {
    return new AppError(503, "DB_UNAVAILABLE", "Service temporarily unavailable. Please retry.");
  }
}

/** The one error response shape used by every non-2xx REST response. */
export function errorBody(code, message, details = []) {
  return { error: { code, message, details } };
}
