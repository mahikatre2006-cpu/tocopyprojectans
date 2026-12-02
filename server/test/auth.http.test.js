// HTTP-layer tests for /api/auth and /api/users with a fake auth service: routing, validation,
// cookies, guards and rate limiting. No database needed. The real service is covered by
// auth.int.test.js (needs MONGODB_TEST_URI).
import jwt from "jsonwebtoken";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { AppError } from "../src/utils/errors.js";
import {
  ACCESS_SECRET,
  cookieValue,
  HIGH_LIMITS,
  rawSetCookie,
  testEnv,
  testLogger,
} from "./helpers.js";

const publicUser = { id: "u1", email: "maya@example.com", displayName: "Maya" };

function fakeService(overrides = {}) {
  return {
    register: vi.fn(async (body) => ({
      user: { ...publicUser, email: body.email, displayName: body.displayName },
      accessToken: "access-1",
      refreshToken: "refresh-1",
    })),
    login: vi.fn(async () => ({
      user: publicUser,
      accessToken: "access-1",
      refreshToken: "refresh-1",
    })),
    refresh: vi.fn(async () => ({
      user: publicUser,
      accessToken: "access-2",
      refreshToken: "refresh-2",
    })),
    logout: vi.fn(async () => {}),
    getUser: vi.fn(async () => publicUser),
    updateProfile: vi.fn(async () => ({
      user: publicUser,
      accessToken: "access-3",
      refreshToken: null,
    })),
    ...overrides,
  };
}

function build({ service = fakeService(), db = "up", limits = HIGH_LIMITS, envOverrides } = {}) {
  const env = testEnv(envOverrides);
  const app = createApp({
    env,
    logger: testLogger(env),
    getDbStatus: () => db,
    authService: service,
    limits,
  });
  return { app, service, env };
}

const goodRegister = { email: "Maya@Example.com", password: "hunter2hunter", displayName: "Maya" };

describe("POST /api/auth/register", () => {
  it("validates input and never calls the service on bad data", async () => {
    const { app, service } = build();
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "nope", password: "short", displayName: "" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    const paths = res.body.error.details.map((d) => d.path).sort();
    expect(paths).toEqual(["displayName", "email", "password"]);
    expect(service.register).not.toHaveBeenCalled();
  });

  it("rejects a missing body", async () => {
    const res = await request(build().app).post("/api/auth/register");
    expect(res.status).toBe(400);
  });

  it("passes normalised data, strips unknown fields, and returns 201 {user, accessToken}", async () => {
    const { app, service } = build();
    const res = await request(app)
      .post("/api/auth/register")
      .send({ ...goodRegister, role: "owner", passwordHash: "x" });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      user: { ...publicUser, email: "maya@example.com" },
      accessToken: "access-1",
    });
    expect(JSON.stringify(res.body)).not.toMatch(/refresh-1|passwordHash/);
    expect(service.register.mock.calls[0][0]).toEqual({
      email: "maya@example.com",
      password: "hunter2hunter",
      displayName: "Maya",
    });
  });

  it("sets the refresh token as an httpOnly, SameSite=Strict cookie scoped to /api/auth", async () => {
    const res = await request(build().app).post("/api/auth/register").send(goodRegister);
    const cookie = rawSetCookie(res, "boardly_rt");

    expect(cookieValue(res, "boardly_rt")).toBe("refresh-1");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/auth/);
    expect(cookie).toMatch(/Max-Age=604800/); // 7 days
    expect(cookie).not.toMatch(/Secure/i);
  });

  it("marks the cookie Secure when COOKIE_SECURE=true", async () => {
    const { app } = build({ envOverrides: { COOKIE_SECURE: "true" } });
    const res = await request(app).post("/api/auth/register").send(goodRegister);
    expect(rawSetCookie(res, "boardly_rt")).toMatch(/Secure/i);
  });

  it("maps EMAIL_TAKEN to 409", async () => {
    const service = fakeService({
      register: vi.fn(async () => {
        throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists.");
      }),
    });
    const res = await request(build({ service }).app).post("/api/auth/register").send(goodRegister);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });
});

describe("POST /api/auth/login", () => {
  it("returns a session on success", async () => {
    const res = await request(build().app)
      .post("/api/auth/login")
      .send({ email: " MAYA@example.com", password: "whatever" });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBe("access-1");
    expect(cookieValue(res, "boardly_rt")).toBe("refresh-1");
  });

  it("passes through the generic credentials error without a cookie", async () => {
    const service = fakeService({
      login: vi.fn(async () => {
        throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
      }),
    });
    const res = await request(build({ service }).app)
      .post("/api/auth/login")
      .send({ email: "a@b.co", password: "x" });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password.",
    });
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("does not leak the password policy on login", async () => {
    const { app, service } = build();
    const res = await request(app).post("/api/auth/login").send({ email: "a@b.co", password: "x" });
    expect(res.status).toBe(200); // a weak/old password is attempted, not rejected by policy
    expect(service.login).toHaveBeenCalled();
  });
});

describe("POST /api/auth/refresh", () => {
  it("reads the cookie, rotates it, and returns a new access token", async () => {
    const { app, service } = build();
    const res = await request(app).post("/api/auth/refresh").set("Cookie", "boardly_rt=old-token");

    expect(res.status).toBe(200);
    expect(service.refresh.mock.calls[0][0]).toBe("old-token");
    expect(res.body).toEqual({ user: publicUser, accessToken: "access-2" });
    expect(cookieValue(res, "boardly_rt")).toBe("refresh-2");
  });

  it("does not set a new cookie for a grace-window replay (refreshToken null)", async () => {
    const service = fakeService({
      refresh: vi.fn(async () => ({ user: publicUser, accessToken: "a", refreshToken: null })),
    });
    const res = await request(build({ service }).app)
      .post("/api/auth/refresh")
      .set("Cookie", "boardly_rt=t");
    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("clears the cookie when the session is dead", async () => {
    const service = fakeService({
      refresh: vi.fn(async () => {
        throw new AppError(401, "REFRESH_REUSED", "Your session is no longer valid.");
      }),
    });
    const res = await request(build({ service }).app)
      .post("/api/auth/refresh")
      .set("Cookie", "boardly_rt=stolen");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("REFRESH_REUSED");
    expect(rawSetCookie(res, "boardly_rt")).toMatch(/boardly_rt=;/);
    expect(rawSetCookie(res, "boardly_rt")).toMatch(/Path=\/api\/auth/);
  });

  it("refuses a foreign Origin before touching the service", async () => {
    const { app, service } = build();
    const res = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", "http://evil.example")
      .set("Cookie", "boardly_rt=t");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(service.refresh).not.toHaveBeenCalled();
  });

  it("accepts the configured client Origin and requests with no Origin", async () => {
    const { app } = build();
    const withOrigin = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", "http://localhost:5173")
      .set("Cookie", "boardly_rt=t");
    expect(withOrigin.status).toBe(200);
    const without = await request(app).post("/api/auth/refresh").set("Cookie", "boardly_rt=t");
    expect(without.status).toBe(200);
  });
});

describe("POST /api/auth/logout", () => {
  it("revokes via the service, clears the cookie and answers 204", async () => {
    const { app, service } = build();
    const res = await request(app).post("/api/auth/logout").set("Cookie", "boardly_rt=mine");
    expect(res.status).toBe(204);
    expect(service.logout.mock.calls[0][0]).toBe("mine");
    expect(rawSetCookie(res, "boardly_rt")).toMatch(/boardly_rt=;/);
  });

  it("is idempotent without a cookie", async () => {
    const res = await request(build().app).post("/api/auth/logout");
    expect(res.status).toBe(204);
  });

  it("refuses a foreign Origin", async () => {
    const res = await request(build().app)
      .post("/api/auth/logout")
      .set("Origin", "http://evil.example");
    expect(res.status).toBe(403);
  });
});

describe("GET/PATCH /api/users/me", () => {
  const bearer = (env) => `Bearer ${signAccessToken({ _id: "u1", displayName: "Maya" }, env)}`;

  it("rejects requests without a token (401 UNAUTHENTICATED)", async () => {
    const res = await request(build().app).get("/api/users/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects a malformed Authorization header", async () => {
    const res = await request(build().app).get("/api/users/me").set("Authorization", "Token abc");
    expect(res.status).toBe(401);
  });

  it("reports an expired token as TOKEN_EXPIRED so the client can refresh", async () => {
    const expired = jwt.sign({}, ACCESS_SECRET, { subject: "u1", expiresIn: -5 });
    const res = await request(build().app)
      .get("/api/users/me")
      .set("Authorization", `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });

  it("returns the profile for a valid token", async () => {
    const { app, service, env } = build();
    const res = await request(app).get("/api/users/me").set("Authorization", bearer(env));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: publicUser });
    expect(service.getUser).toHaveBeenCalledWith("u1");
  });

  it("validates profile updates", async () => {
    const { app, env, service } = build();
    const res = await request(app)
      .patch("/api/users/me")
      .set("Authorization", bearer(env))
      .send({ newPassword: "brandnew123" }); // current password missing
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("currentPassword");
    expect(service.updateProfile).not.toHaveBeenCalled();
  });

  it("applies a valid update for the authenticated user only", async () => {
    const { app, env, service } = build();
    const res = await request(app)
      .patch("/api/users/me")
      .set("Authorization", bearer(env))
      .send({ displayName: "  Maya R ", userId: "someone-else" });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBe("access-3");
    expect(service.updateProfile.mock.calls[0][0]).toBe("u1"); // from the token, not the body
    expect(service.updateProfile.mock.calls[0][1]).toEqual({ displayName: "Maya R" });
  });
});

describe("database availability", () => {
  it("answers 503 DB_UNAVAILABLE for auth routes when the database is down", async () => {
    const { app, service } = build({ db: "down" });
    const res = await request(app).post("/api/auth/login").send({ email: "a@b.co", password: "x" });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("DB_UNAVAILABLE");
    expect(service.login).not.toHaveBeenCalled();
  });

  it("checks the token before the database for /users/me", async () => {
    const { app, env } = build({ db: "down" });
    expect((await request(app).get("/api/users/me")).status).toBe(401);
    const withToken = await request(app)
      .get("/api/users/me")
      .set("Authorization", `Bearer ${signAccessToken({ _id: "u1", displayName: "M" }, env)}`);
    expect(withToken.status).toBe(503);
  });

  it("keeps /api/health available", async () => {
    const res = await request(build({ db: "down" }).app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.db).toBe("down");
  });
});

describe("rate limiting (M1-09)", () => {
  const tight = {
    ...HIGH_LIMITS,
    auth: { windowMs: 60_000, limit: 2 },
  };

  it("limits login attempts per IP + email and answers 429 in the standard shape", async () => {
    const { app } = build({ limits: tight });
    const attempt = (email) => request(app).post("/api/auth/login").send({ email, password: "x" });

    expect((await attempt("a@b.co")).status).toBe(200);
    expect((await attempt("a@b.co")).status).toBe(200);
    const blocked = await attempt("a@b.co");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    expect(blocked.headers["ratelimit-policy"] ?? blocked.headers["ratelimit"]).toBeDefined();

    // A different email has its own budget.
    expect((await attempt("other@b.co")).status).toBe(200);
  });

  it("treats the same email in different letter case as one key", async () => {
    const { app } = build({ limits: tight });
    const attempt = (email) => request(app).post("/api/auth/login").send({ email, password: "x" });
    await attempt("a@b.co");
    await attempt("A@B.CO");
    expect((await attempt(" a@b.co ")).status).toBe(429);
  });

  it("applies an extra per-IP cap so rotating emails cannot dodge the limit", async () => {
    const { app } = build({ limits: { ...HIGH_LIMITS, authIp: { windowMs: 60_000, limit: 3 } } });
    const attempt = (n) =>
      request(app)
        .post("/api/auth/login")
        .send({ email: `u${n}@b.co`, password: "x" });
    await attempt(1);
    await attempt(2);
    await attempt(3);
    expect((await attempt(4)).status).toBe(429);
  });

  it("limits refresh per IP", async () => {
    const { app } = build({ limits: { ...HIGH_LIMITS, refresh: { windowMs: 60_000, limit: 1 } } });
    expect(
      (await request(app).post("/api/auth/refresh").set("Cookie", "boardly_rt=t")).status,
    ).toBe(200);
    expect(
      (await request(app).post("/api/auth/refresh").set("Cookie", "boardly_rt=t")).status,
    ).toBe(429);
  });
});
