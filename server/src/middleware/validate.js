/**
 * Validate req[source] against a Zod schema. On success the parsed (normalised, unknown-fields
 * stripped) data is available as req.valid[source]; on failure the ZodError goes to the central
 * error handler, which answers 400 VALIDATION_ERROR with per-field details.
 */
export function validate(schema, source = "body") {
  return function validateRequest(req, res, next) {
    const result = schema.safeParse(req[source]);
    if (!result.success) return next(result.error);
    req.valid = { ...req.valid, [source]: result.data };
    return next();
  };
}
