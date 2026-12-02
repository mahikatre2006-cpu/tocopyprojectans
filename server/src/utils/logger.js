import pino from "pino";

/**
 * Structured logger. Pretty output in development, silent in tests unless LOG_LEVEL says otherwise.
 * `destination` (tests only) is a stream to write the log lines to instead of the console.
 */
export function createLogger(env, destination) {
  const level = env.isTest && env.LOG_LEVEL === "info" ? "silent" : env.LOG_LEVEL;

  return pino(
    {
      level,
      // Never log credentials (NFR-03).
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          'res.headers["set-cookie"]',
          "*.password",
          "*.token",
          "*.accessToken",
          "*.refreshToken",
        ],
        censor: "[redacted]",
      },
      ...(env.NODE_ENV === "development" && !destination
        ? {
            transport: {
              target: "pino-pretty",
              options: { colorize: true, translateTime: "HH:MM:ss" },
            },
          }
        : {}),
    },
    destination,
  );
}
