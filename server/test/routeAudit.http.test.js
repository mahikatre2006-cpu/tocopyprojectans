// M14-01 / AC-12: an audit of the WHOLE route table, so a route added later cannot be forgotten.
//
// It walks the routes Express actually has (not a hand-written list), then:
//   1. calls each one with no token / a forged token / an expired token -> must be 401,
//      except a short, explained list of public routes;
//   2. calls each board route as a stranger -> 404 (the board must look like it does not exist);
//   3. calls each owner-only board route as an editor and as a viewer -> 403.
// No database is used: the guards answer before any handler runs.
import jwt from "jsonwebtoken";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { ACCESS_SECRET, HIGH_LIMITS, testEnv, testLogger } from "./helpers.js";
import { listRoutes } from "./routeList.js";

const BOARD_ID = "665f1c2e9b1d8a0012345678";
const USER_ID = "665f1c2e9b1d8a00aaaaaaaa";

/** Routes that are public ON PURPOSE, and why. Anything else without a token is a bug. */
const PUBLIC = {
  "GET /api/health": "load balancers and uptime checks have no account",
  "POST /api/auth/register": "how an account is made",
  "POST /api/auth/login": "how a session starts",
  "POST /api/auth/refresh":
    "uses the httpOnly refresh cookie (and an Origin check), not a bearer token",
  "POST /api/auth/logout":
    "uses the refresh cookie (and an Origin check); it must still work after the access token expired",
};

/** Owner-only board routes: everything the other roles must be refused with 403. */
const OWNER_ONLY = [
  "PATCH /api/boards/:boardId",
  "DELETE /api/boards/:boardId",
  "PATCH /api/boards/:boardId/members/:userId",
  "DELETE /api/boards/:boardId/members/:userId",
  "POST /api/boards/:boardId/invites",
  "GET /api/boards/:boardId/invites",
  "DELETE /api/boards/:boardId/invites/:inviteId",
];

const fill = (path) =>
  path
    .replace(":boardId", BOARD_ID)
    .replace(":userId", USER_ID)
    .replace(":inviteId", "665f1c2e9b1d8a00bbbbbbbb")
    .replace(":code", "K7Q2M-9XPA4");

function build(role) {
  const env = testEnv();
  const app = createApp({
    env,
    logger: testLogger(env),
    getDbStatus: () => "up",
    limits: HIGH_LIMITS,
    authService: {},
    findMembership: vi.fn(async () => (role ? { boardId: BOARD_ID, userId: USER_ID, role } : null)),
  });
  const token = signAccessToken({ _id: USER_ID, displayName: "Maya" }, env);
  return { app, auth: { Authorization: `Bearer ${token}` } };
}

const call = (app, { method, path }, headers = {}) =>
  request(app)[method.toLowerCase()](fill(path)).set(headers).send({});

const { app: anonymousApp } = build(null);
const routes = listRoutes(anonymousApp);
const key = (route) => `${route.method} ${route.path}`;
const protectedRoutes = routes.filter((route) => !(key(route) in PUBLIC));

describe("the route table", () => {
  it("finds the routes (guards against the walker silently finding nothing)", () => {
    expect(routes.length).toBeGreaterThanOrEqual(20);
    expect(routes.map(key)).toContain("PATCH /api/boards/:boardId");
    expect(routes.map(key)).toContain("POST /api/join");
  });

  it("has every public route on the explained list, and nothing on the list that does not exist", () => {
    for (const name of Object.keys(PUBLIC)) expect(routes.map(key)).toContain(name);
  });
});

describe("every route that is not public needs a valid access token (AC-12)", () => {
  const forged = jwt.sign({ sub: USER_ID }, "not-the-real-secret", { algorithm: "HS256" });
  const expired = jwt.sign({ sub: USER_ID, name: "Maya" }, ACCESS_SECRET, {
    algorithm: "HS256",
    expiresIn: -10,
  });
  const noneAlgorithm = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from(
    JSON.stringify({ sub: USER_ID }),
  ).toString("base64url")}.`;

  const attempts = {
    "no Authorization header": {},
    "a token signed with the wrong secret": { Authorization: `Bearer ${forged}` },
    "an expired token": { Authorization: `Bearer ${expired}` },
    'an unsigned ("alg: none") token': { Authorization: `Bearer ${noneAlgorithm}` },
    "a wrong scheme": { Authorization: "Basic dXNlcjpwYXNz" },
  };

  for (const [label, headers] of Object.entries(attempts)) {
    it(`answers 401 with ${label}`, async () => {
      for (const route of protectedRoutes) {
        const res = await call(anonymousApp, route, headers);
        expect(res.status, `${key(route)} with ${label}`).toBe(401);
      }
    });
  }
});

describe("board routes hide boards from people who are not members", () => {
  const boardRoutes = protectedRoutes.filter((route) => route.path.includes(":boardId"));

  it("covers the board routes", () => {
    expect(boardRoutes.length).toBeGreaterThanOrEqual(10);
  });

  it("answers 404 to a signed-in stranger, the same as for a board that does not exist", async () => {
    const { app, auth } = build(null);
    for (const route of boardRoutes) {
      const res = await call(app, route, auth);
      expect(res.status, key(route)).toBe(404);
    }
  });

  it("answers 404 to a malformed board id, never an error that leaks anything", async () => {
    const { app, auth } = build("owner");
    for (const route of boardRoutes) {
      const res = await request(app)
        [route.method.toLowerCase()](fill(route.path).replace(BOARD_ID, "not-an-id"))
        .set(auth)
        .send({});
      expect(res.status, key(route)).toBe(404);
    }
  });
});

describe("owner-only board routes refuse the other roles (403)", () => {
  it("lists only routes that exist", () => {
    for (const name of OWNER_ONLY) expect(routes.map(key)).toContain(name);
  });

  for (const role of ["editor", "viewer"]) {
    it(`answers 403 to a ${role}`, async () => {
      const { app, auth } = build(role);
      for (const name of OWNER_ONLY) {
        const [method, path] = name.split(" ");
        const res = await call(app, { method, path }, auth);
        expect(res.status, name).toBe(403);
      }
    });
  }
});
