// Integration tests: real auth service + real MongoDB (an Atlas *test* database).
//
// Runs only when MONGODB_TEST_URI is set (server/.env). It deletes all users and refresh tokens in
// that database before every test, so it REFUSES to run unless the database name contains "test".
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { initModels, RefreshToken, User } from "../src/models/index.js";
import { hashRefreshToken } from "../src/utils/tokens.js";
import {
  cookieValue,
  HIGH_LIMITS,
  rawSetCookie,
  REFRESH_SECRET,
  testEnv,
  testLogger,
} from "./helpers.js";

const TEST_URI = process.env.MONGODB_TEST_URI;

describe.skipIf(!TEST_URI)("auth against MongoDB (integration)", () => {
  const env = testEnv();
  let app;

  beforeAll(async () => {
    await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
    if (!/test/i.test(mongoose.connection.name)) {
      const name = mongoose.connection.name;
      await mongoose.disconnect();
      throw new Error(
        `Refusing to run: database "${name}" does not look like a test database. ` +
          `Put "test" in the database name of MONGODB_TEST_URI (e.g. .../boardly_test).`,
      );
    }
    await initModels();
    app = createApp({
      env,
      logger: testLogger(env),
      getDbStatus: () => (mongoose.connection.readyState === 1 ? "up" : "down"),
      limits: HIGH_LIMITS,
    });
  });

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), RefreshToken.deleteMany({})]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  const creds = { email: "maya@example.com", password: "hunter2hunter", displayName: "Maya" };
  const register = (body = creds) => request(app).post("/api/auth/register").send(body);
  const login = (body = { email: creds.email, password: creds.password }) =>
    request(app).post("/api/auth/login").send(body);
  const refresh = (token) =>
    request(app).post("/api/auth/refresh").set("Cookie", `boardly_rt=${token}`);
  const tokenHash = (t) => hashRefreshToken(t, REFRESH_SECRET);

  describe("register", () => {
    it("creates the account and a session", async () => {
      const res = await register();
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ email: "maya@example.com", displayName: "Maya" });
      expect(res.body.user.id).toMatch(/^[0-9a-f]{24}$/);
      expect(res.body.accessToken).toBeTruthy();
      expect(cookieValue(res, "boardly_rt")).toBeTruthy();
    });

    it("stores only a bcrypt hash, never the password, and never returns it", async () => {
      const res = await register();
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|hunter2/);

      const stored = await User.findOne({ email: creds.email }).select("+passwordHash").lean();
      expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
      expect(stored.passwordHash).not.toContain("hunter2hunter");
    });

    it("stores only a hash of the refresh token", async () => {
      const res = await register();
      const raw = cookieValue(res, "boardly_rt");
      const docs = await RefreshToken.find({}).lean();
      expect(docs).toHaveLength(1);
      expect(docs[0].tokenHash).toBe(tokenHash(raw));
      expect(JSON.stringify(docs[0])).not.toContain(raw);
    });

    it("normalises the email and rejects duplicates case-insensitively (409)", async () => {
      expect((await register({ ...creds, email: "  Maya@Example.COM " })).status).toBe(201);
      const dup = await register({ ...creds, email: "MAYA@example.com" });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe("EMAIL_TAKEN");
      expect(await User.countDocuments()).toBe(1);
    });

    it("lets exactly one of two simultaneous sign-ups for the same email win", async () => {
      const results = await Promise.all([register(), register()]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await User.countDocuments()).toBe(1);
    });

    it("creates the unique email index", async () => {
      const indexes = await User.collection.indexes();
      expect(indexes.some((i) => i.key.email === 1 && i.unique)).toBe(true);
    });
  });

  describe("login", () => {
    it("signs in with the normalised email and issues a fresh session", async () => {
      await register();
      const res = await login({ email: " MAYA@example.com", password: creds.password });
      expect(res.status).toBe(200);
      expect(res.body.user.displayName).toBe("Maya");
      expect(cookieValue(res, "boardly_rt")).toBeTruthy();
    });

    it("gives the identical generic error for a wrong password and an unknown email", async () => {
      await register();
      const wrongPassword = await login({ email: creds.email, password: "wrongpass1" });
      const unknownEmail = await login({ email: "ghost@example.com", password: "wrongpass1" });

      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(wrongPassword.body).toEqual(unknownEmail.body);
      expect(wrongPassword.body.error.message).toBe("Invalid email or password.");
      expect(wrongPassword.headers["set-cookie"]).toBeUndefined();
    });
  });

  describe("refresh token rotation", () => {
    it("rotates: the old token is retired and a new one issued in the same family", async () => {
      const t1 = cookieValue(await register(), "boardly_rt");
      const res = await refresh(t1);

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeTruthy();
      expect(res.body.user.email).toBe(creds.email);
      const t2 = cookieValue(res, "boardly_rt");
      expect(t2).toBeTruthy();
      expect(t2).not.toBe(t1);

      const [d1, d2] = await Promise.all([
        RefreshToken.findOne({ tokenHash: tokenHash(t1) }),
        RefreshToken.findOne({ tokenHash: tokenHash(t2) }),
      ]);
      expect(d1.rotatedAt).toBeTruthy();
      expect(d2.rotatedAt).toBeNull();
      expect(d2.family).toBe(d1.family);
    });

    it("can be chained: every new token works exactly once", async () => {
      let token = cookieValue(await register(), "boardly_rt");
      for (let i = 0; i < 3; i++) {
        const res = await refresh(token);
        expect(res.status).toBe(200);
        token = cookieValue(res, "boardly_rt");
      }
    });

    it("tolerates a concurrent-tab replay within the grace window without a new cookie", async () => {
      const t1 = cookieValue(await register(), "boardly_rt");
      const winner = await refresh(t1);
      const replay = await refresh(t1); // second tab, same old cookie, a moment later

      expect(winner.status).toBe(200);
      expect(replay.status).toBe(200);
      expect(replay.body.accessToken).toBeTruthy();
      expect(replay.headers["set-cookie"]).toBeUndefined(); // must not overwrite the winner's cookie

      // ... and the winner's token still works (family not revoked).
      expect((await refresh(cookieValue(winner, "boardly_rt"))).status).toBe(200);
    });

    it("lets exactly one of two simultaneous refreshes rotate", async () => {
      const t1 = cookieValue(await register(), "boardly_rt");
      const [a, b] = await Promise.all([refresh(t1), refresh(t1)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const cookies = [cookieValue(a, "boardly_rt"), cookieValue(b, "boardly_rt")].filter(Boolean);
      expect(cookies).toHaveLength(1);
      expect(await RefreshToken.countDocuments({ rotatedAt: null, revokedAt: null })).toBe(1);
    });

    it("detects reuse after the grace window: 401 REFRESH_REUSED and the whole family is revoked", async () => {
      const t1 = cookieValue(await register(), "boardly_rt");
      const t2 = cookieValue(await refresh(t1), "boardly_rt");

      // Pretend t1 was rotated a minute ago, i.e. a thief replays a stolen, retired token.
      await RefreshToken.updateOne(
        { tokenHash: tokenHash(t1) },
        { $set: { rotatedAt: new Date(Date.now() - 60_000) } },
      );
      const stolen = await refresh(t1);
      expect(stolen.status).toBe(401);
      expect(stolen.body.error.code).toBe("REFRESH_REUSED");
      expect(rawSetCookie(stolen, "boardly_rt")).toMatch(/boardly_rt=;/); // cookie cleared

      // The legitimate holder of t2 is signed out too (family revoked).
      const legit = await refresh(t2);
      expect(legit.status).toBe(401);
      expect(legit.body.error.code).toBe("REFRESH_INVALID");
      expect(await RefreshToken.countDocuments({ revokedAt: null })).toBe(0);
    });

    it("rejects unknown, missing and expired tokens with REFRESH_INVALID", async () => {
      expect((await refresh("not-a-real-token")).body.error.code).toBe("REFRESH_INVALID");
      expect((await request(app).post("/api/auth/refresh")).body.error.code).toBe(
        "REFRESH_INVALID",
      );

      const t1 = cookieValue(await register(), "boardly_rt");
      await RefreshToken.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await refresh(t1)).body.error.code).toBe("REFRESH_INVALID");
    });

    it("keeps sessions of different logins independent", async () => {
      await register();
      const a = cookieValue(await login(), "boardly_rt");
      const b = cookieValue(await login(), "boardly_rt");
      expect((await refresh(a)).status).toBe(200);
      expect((await refresh(b)).status).toBe(200);
    });

    it("rejects a refresh for a user that no longer exists and revokes the family", async () => {
      const t1 = cookieValue(await register(), "boardly_rt");
      await User.deleteMany({});
      const res = await refresh(t1);
      expect(res.status).toBe(401);
      expect(await RefreshToken.countDocuments({ revokedAt: null })).toBe(0);
    });
  });

  describe("logout", () => {
    it("revokes the session so its refresh token stops working", async () => {
      const t1 = cookieValue(await register(), "boardly_rt");
      const out = await request(app).post("/api/auth/logout").set("Cookie", `boardly_rt=${t1}`);
      expect(out.status).toBe(204);
      expect(rawSetCookie(out, "boardly_rt")).toMatch(/boardly_rt=;/);

      expect((await refresh(t1)).status).toBe(401);
    });

    it("also ends later rotations of the same session", async () => {
      const t1 = cookieValue(await register(), "boardly_rt");
      const t2 = cookieValue(await refresh(t1), "boardly_rt");
      await request(app).post("/api/auth/logout").set("Cookie", `boardly_rt=${t2}`);
      expect((await refresh(t2)).status).toBe(401);
    });

    it("does not touch other sessions of the same user", async () => {
      await register();
      const a = cookieValue(await login(), "boardly_rt");
      const b = cookieValue(await login(), "boardly_rt");
      await request(app).post("/api/auth/logout").set("Cookie", `boardly_rt=${a}`);
      expect((await refresh(b)).status).toBe(200);
    });

    it("is a harmless no-op for unknown tokens", async () => {
      const res = await request(app).post("/api/auth/logout").set("Cookie", "boardly_rt=whatever");
      expect(res.status).toBe(204);
    });
  });

  describe("/api/users/me", () => {
    async function session() {
      const res = await register();
      return { token: res.body.accessToken, cookie: cookieValue(res, "boardly_rt") };
    }
    const auth = (token) => ({ Authorization: `Bearer ${token}` });

    it("returns the signed-in user's profile", async () => {
      const { token } = await session();
      const res = await request(app).get("/api/users/me").set(auth(token));
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ email: creds.email, displayName: "Maya" });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
    });

    it("updates the display name and returns a fresh access token", async () => {
      const { token } = await session();
      const res = await request(app)
        .patch("/api/users/me")
        .set(auth(token))
        .send({ displayName: "  Maya R  " });
      expect(res.status).toBe(200);
      expect(res.body.user.displayName).toBe("Maya R");
      expect((await User.findOne({ email: creds.email })).displayName).toBe("Maya R");
    });

    it("rejects a password change with the wrong current password (field error)", async () => {
      const { token } = await session();
      const res = await request(app)
        .patch("/api/users/me")
        .set(auth(token))
        .send({ currentPassword: "not-my-password1", newPassword: "brandnewpass1" });
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].path).toBe("currentPassword");
    });

    it("changes the password, signs out every other session, and keeps the caller signed in", async () => {
      const first = await session(); // session A (register)
      const otherCookie = cookieValue(await login(), "boardly_rt"); // session B

      const res = await request(app)
        .patch("/api/users/me")
        .set(auth(first.token))
        .send({ currentPassword: creds.password, newPassword: "brandnewpass1" });
      expect(res.status).toBe(200);
      const newCookie = cookieValue(res, "boardly_rt");
      expect(newCookie).toBeTruthy();

      expect((await refresh(first.cookie)).status).toBe(401); // old sessions revoked
      expect((await refresh(otherCookie)).status).toBe(401);
      expect((await refresh(newCookie)).status).toBe(200); // caller's new session works

      expect((await login()).status).toBe(401); // old password no longer works
      expect((await login({ email: creds.email, password: "brandnewpass1" })).status).toBe(200);
    });
  });
});
