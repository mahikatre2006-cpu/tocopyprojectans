// M14-03 / S-15: nothing secret may reach the logs - not passwords, tokens, cookies or invite codes -
// not even when a request fails with an unexpected error.
import { Writable } from "node:stream";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/utils/logger.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { HIGH_LIMITS, testEnv } from "./helpers.js";

const USER_ID = "665f1c2e9b1d8a00aaaaaaaa";
const PASSWORD = "Sup3r-Secret-Passw0rd!";
const REFRESH = "refresh-token-value-0123456789abcdef";
const CODE = "K7Q2M-9XPA4";

function build() {
  const env = testEnv({ LOG_LEVEL: "trace" });
  let text = "";
  const sink = new Writable({
    write(chunk, _encoding, done) {
      text += chunk.toString();
      done();
    },
  });
  const boom = async () => {
    throw new Error("database exploded");
  };
  const app = createApp({
    env,
    logger: createLogger(env, sink),
    getDbStatus: () => "up",
    limits: HIGH_LIMITS,
    authService: { login: boom, refresh: boom, register: boom },
    inviteService: { preview: boom, joinWithCode: boom, joinWithLink: boom },
    findMembership: async () => null,
  });
  const token = signAccessToken({ _id: USER_ID, displayName: "Maya" }, env);
  return { app, token, logs: () => text };
}

describe("what the logs contain", () => {
  it("never holds passwords, tokens, cookies or invite codes", async () => {
    const { app, token, logs } = build();

    await request(app)
      .post("/api/auth/login")
      .send({ email: "maya@example.com", password: PASSWORD });
    await request(app)
      .post("/api/auth/register")
      .send({ email: "maya@example.com", password: PASSWORD, displayName: "Maya" });
    await request(app)
      .post("/api/auth/refresh")
      .set("Origin", "http://localhost:5173")
      .set("Cookie", `boardly_refresh=${REFRESH}`);
    await request(app)
      .get("/api/invites/" + CODE)
      .set("Authorization", `Bearer ${token}`);
    await request(app).post(`/api/invites/${CODE}/join`).set("Authorization", `Bearer ${token}`);
    await request(app).get("/api/users/me").set("Authorization", "Bearer forged.token.value");

    const text = logs();
    expect(text.length).toBeGreaterThan(200); // something WAS logged, so the checks below mean something
    expect(text).toContain("database exploded"); // the unexpected errors were logged...
    for (const secret of [PASSWORD, REFRESH, CODE, token, "forged.token.value"]) {
      expect(text, `log contains ${secret.slice(0, 8)}...`).not.toContain(secret);
    }
  });
});
