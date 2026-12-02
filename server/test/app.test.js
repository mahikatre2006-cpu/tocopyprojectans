import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createLogger } from "../src/utils/logger.js";

function build(dbStatus = "not_configured", envOverrides = {}) {
  const env = loadEnv({ NODE_ENV: "test", ...envOverrides });
  return createApp({ env, logger: createLogger(env), getDbStatus: () => dbStatus });
}

describe("GET /api/health", () => {
  it("returns ok and reports a database that is not configured yet", async () => {
    const res = await request(build("not_configured")).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.db).toBe("not_configured");
    expect(typeof res.body.uptime).toBe("number");
  });

  it("reports the database honestly when it is down", async () => {
    const res = await request(build("down")).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.db).toBe("down");
  });
});

describe("error handling", () => {
  it("answers unknown API routes with the standard error shape", async () => {
    const res = await request(build()).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: "NOT_FOUND", message: "Route GET /api/nope not found.", details: [] },
    });
  });

  it("rejects malformed JSON with 400 VALIDATION_ERROR", async () => {
    const res = await request(build())
      .post("/api/health")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects bodies over 100 kB with 413 PAYLOAD_TOO_LARGE", async () => {
    const res = await request(build())
      .post("/api/anything")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ blob: "x".repeat(150_000) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("never leaks stack traces on unexpected errors", async () => {
    const env = loadEnv({ NODE_ENV: "test" });
    const logger = createLogger(env);
    const app = createApp({ env, logger, getDbStatus: () => "down" });
    // Force an unexpected error through the health route's dependency.
    const broken = createApp({
      env,
      logger,
      getDbStatus: () => {
        throw new Error("secret internal detail");
      },
    });
    expect((await request(app).get("/api/health")).status).toBe(200);
    const res = await request(broken).get("/api/health");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL");
    expect(JSON.stringify(res.body)).not.toMatch(/secret internal detail|at \w+ \(/);
  });
});

describe("security headers and CORS", () => {
  it("sets helmet headers and hides x-powered-by", async () => {
    const res = await request(build()).get("/api/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("allows only configured origins, with credentials", async () => {
    const app = build("not_configured", { CLIENT_ORIGIN: "http://localhost:5173" });

    const allowed = await request(app).get("/api/health").set("Origin", "http://localhost:5173");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

    const denied = await request(app).get("/api/health").set("Origin", "http://evil.example");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
