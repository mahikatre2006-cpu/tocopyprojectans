import { z } from "zod";

// Treat "" (e.g. a blank line copied from .env.example) the same as "not set".
const optionalString = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());
const optionalSecret = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z.string().min(32, "must be at least 32 characters").optional(),
);

const booleanish = z.preprocess((v) => {
  if (v === undefined || v === "") return undefined;
  if (typeof v === "string") return v.toLowerCase() === "true";
  return v;
}, z.boolean().default(false));

const emptyAsUndefined = (schema) => z.preprocess((v) => (v === "" ? undefined : v), schema);

const schema = z
  .object({
    NODE_ENV: emptyAsUndefined(
      z.enum(["development", "test", "production"]).default("development"),
    ),
    PORT: emptyAsUndefined(z.coerce.number().int().min(1).max(65535).default(4000)),
    // Comma-separated list of allowed browser origins (REST CORS + Socket.IO CORS).
    CLIENT_ORIGIN: emptyAsUndefined(z.string().default("http://localhost:5173")),
    LOG_LEVEL: emptyAsUndefined(
      z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    ),

    // Required outside tests (enforced in superRefine below). Atlas SRV connection string.
    MONGODB_URI: optionalString,
    JWT_ACCESS_SECRET: optionalSecret,
    JWT_REFRESH_SECRET: optionalSecret,
    ACCESS_TOKEN_TTL: emptyAsUndefined(z.string().default("15m")),
    REFRESH_TOKEN_TTL_DAYS: emptyAsUndefined(z.coerce.number().int().min(1).max(90).default(7)),
    COOKIE_SECURE: booleanish,
    // bcrypt work factor. 12 in production; tests lower it for speed.
    BCRYPT_COST: emptyAsUndefined(z.coerce.number().int().min(4).max(15).default(12)),
    // Multiplies every rate limit. Only for automated end-to-end runs, where one machine signs in
    // many throwaway users; production must keep 1 (checked below).
    RATE_LIMIT_MULTIPLIER: emptyAsUndefined(z.coerce.number().int().min(1).max(1000).default(1)),
  })
  .superRefine((env, ctx) => {
    if (env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["JWT_REFRESH_SECRET"],
        message: "must be different from JWT_ACCESS_SECRET",
      });
    }
    // From M1 the database and both secrets are mandatory everywhere except automated tests,
    // which inject their own values.
    if (env.NODE_ENV !== "test") {
      for (const key of ["MONGODB_URI", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"]) {
        if (!env[key]) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: "is required (see server/.env.example and docs/SETUP.md)",
          });
        }
      }
    }
    if (env.NODE_ENV === "production" && !env.COOKIE_SECURE) {
      ctx.addIssue({
        code: "custom",
        path: ["COOKIE_SECURE"],
        message: "must be true in production (the login cookie must only travel over HTTPS)",
      });
    }
    if (env.NODE_ENV === "production") {
      const insecure = env.CLIENT_ORIGIN.split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin && !origin.startsWith("https://"));
      if (insecure.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["CLIENT_ORIGIN"],
          message: "must be https:// addresses in production",
        });
      }
    }
    if (env.NODE_ENV === "production" && env.RATE_LIMIT_MULTIPLIER !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["RATE_LIMIT_MULTIPLIER"],
        message: "must be 1 in production (rate limits may not be loosened)",
      });
    }
    if (env.NODE_ENV === "production" && env.BCRYPT_COST < 10) {
      ctx.addIssue({
        code: "custom",
        path: ["BCRYPT_COST"],
        message: "must be at least 10 in production",
      });
    }
  });

export class EnvError extends Error {
  constructor(issues) {
    const lines = issues.map((i) => `  - ${i.path.join(".") || "(env)"}: ${i.message}`);
    super(`Invalid environment configuration:\n${lines.join("\n")}\nSee server/.env.example.`);
    this.name = "EnvError";
    this.issues = issues;
  }
}

/**
 * Validate and normalise environment variables. Throws EnvError (never exits) so it is testable;
 * src/index.js turns the error into a clear message and a non-zero exit code.
 */
export function loadEnv(source = process.env) {
  const result = schema.safeParse(source);
  if (!result.success) throw new EnvError(result.error.issues);

  const env = result.data;
  return Object.freeze({
    ...env,
    CLIENT_ORIGINS: env.CLIENT_ORIGIN.split(",")
      .map((o) => o.trim().replace(/\/$/, ""))
      .filter(Boolean),
    isProduction: env.NODE_ENV === "production",
    isTest: env.NODE_ENV === "test",
  });
}
