// Route-level tests for /api/boards using fakes (no database).
// They check WHO is allowed to call each route and how input is handled.
// The real database behaviour is covered by boards.int.test.js.
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { AppError } from "../src/utils/errors.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { HIGH_LIMITS, testEnv, testLogger } from "./helpers.js";

const BOARD_ID = "665f1c2e9b1d8a0012345678";
const USER_ID = "665f1c2e9b1d8a00aaaaaaaa";

const publicBoard = (role = "owner") => ({ id: BOARD_ID, name: "Sprint planning", role });

/** A board service whose every method is a spy that returns something sensible. */
function fakeBoardService(overrides = {}) {
  return {
    createBoard: vi.fn(async (userId, name) => ({
      ...publicBoard(),
      name: name ?? "Untitled board",
    })),
    getBoard: vi.fn(async (boardId, membership) => publicBoard(membership.role)),
    renameBoard: vi.fn(async (boardId, name, role) => ({ ...publicBoard(role), name })),
    deleteBoard: vi.fn(async () => {}),
    leaveBoard: vi.fn(async () => {}),
    ...overrides,
  };
}

/** Build the app with a pretend membership table: { "<boardId>": "owner" | "editor" | "viewer" }. */
function build({
  roles = {},
  boardService = fakeBoardService(),
  db = "up",
  limits = HIGH_LIMITS,
} = {}) {
  const env = testEnv();
  const findMembership = vi.fn(async (boardId) =>
    roles[boardId] ? { _id: "m1", boardId, userId: USER_ID, role: roles[boardId] } : null,
  );
  const app = createApp({
    env,
    logger: testLogger(env),
    getDbStatus: () => db,
    boardService,
    findMembership,
    limits,
    // The auth service is never reached in these tests (the token is signed directly below).
    authService: {},
  });
  const token = signAccessToken({ _id: USER_ID, displayName: "Maya" }, env);
  const auth = { Authorization: `Bearer ${token}` };
  return { app, auth, boardService, findMembership };
}

describe("authentication", () => {
  it.each([
    ["POST", "/api/boards"],
    ["GET", `/api/boards/${BOARD_ID}`],
    ["PATCH", `/api/boards/${BOARD_ID}`],
    ["DELETE", `/api/boards/${BOARD_ID}`],
    ["POST", `/api/boards/${BOARD_ID}/leave`],
  ])("%s %s requires a signed-in user", async (method, url) => {
    const { app, boardService } = build({ roles: { [BOARD_ID]: "owner" } });
    const res = await request(app)[method.toLowerCase()](url);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(boardService.createBoard).not.toHaveBeenCalled();
  });

  it("answers 503 when the database is down", async () => {
    const { app, auth } = build({ db: "down" });
    const res = await request(app).post("/api/boards").set(auth).send({ name: "x" });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("DB_UNAVAILABLE");
  });
});

describe("POST /api/boards (create)", () => {
  it("creates a board for the signed-in user and returns 201", async () => {
    const { app, auth, boardService } = build();
    const res = await request(app)
      .post("/api/boards")
      .set(auth)
      .send({ name: "  Sprint planning " });

    expect(res.status).toBe(201);
    expect(res.body.board).toMatchObject({ id: BOARD_ID, role: "owner" });
    expect(boardService.createBoard).toHaveBeenCalledWith(USER_ID, "Sprint planning");
  });

  it("uses the default name when none (or a blank one) is given", async () => {
    const { app, auth, boardService } = build();
    await request(app).post("/api/boards").set(auth).send({});
    await request(app).post("/api/boards").set(auth).send({ name: "   " });

    expect(boardService.createBoard.mock.calls.map((call) => call[1])).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("rejects a name longer than 80 characters", async () => {
    const { app, auth, boardService } = build();
    const res = await request(app)
      .post("/api/boards")
      .set(auth)
      .send({ name: "a".repeat(81) });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("name");
    expect(boardService.createBoard).not.toHaveBeenCalled();
  });

  it("ignores fields the client must not control, such as the owner", async () => {
    const { app, auth, boardService } = build();
    await request(app)
      .post("/api/boards")
      .set(auth)
      .send({ name: "Mine", ownerId: "someone-else", role: "viewer" });

    expect(boardService.createBoard).toHaveBeenCalledWith(USER_ID, "Mine");
  });

  it("limits how many boards one user can create per hour", async () => {
    const limits = { ...HIGH_LIMITS, boardCreate: { windowMs: 60_000, limit: 2 } };
    const { app, auth } = build({ limits });

    expect((await request(app).post("/api/boards").set(auth).send({})).status).toBe(201);
    expect((await request(app).post("/api/boards").set(auth).send({})).status).toBe(201);
    const blocked = await request(app).post("/api/boards").set(auth).send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
  });
});

describe("who may see a board (404 for strangers)", () => {
  it("returns 404 - not 403 - to someone who is not a member", async () => {
    const { app, auth, boardService } = build({ roles: {} });
    const res = await request(app).get(`/api/boards/${BOARD_ID}`).set(auth);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(boardService.getBoard).not.toHaveBeenCalled();
  });

  it("returns the same 404 for a malformed id, without touching the database", async () => {
    const { app, auth, findMembership } = build();
    for (const bad of ["abc", "../etc/passwd", "%7B%24ne%7D", "665f1c2e9b1d8a001234567"]) {
      const res = await request(app).get(`/api/boards/${bad}`).set(auth);
      expect(res.status).toBe(404);
    }
    expect(findMembership).not.toHaveBeenCalled();
  });

  it.each(["owner", "editor", "viewer"])(
    "lets a %s open the board and tells them their role",
    async (role) => {
      const { app, auth } = build({ roles: { [BOARD_ID]: role } });
      const res = await request(app).get(`/api/boards/${BOARD_ID}`).set(auth);

      expect(res.status).toBe(200);
      expect(res.body.board.role).toBe(role);
    },
  );
});

describe("PATCH /api/boards/:boardId (rename) - owner only", () => {
  it("renames for the owner", async () => {
    const { app, auth, boardService } = build({ roles: { [BOARD_ID]: "owner" } });
    const res = await request(app)
      .patch(`/api/boards/${BOARD_ID}`)
      .set(auth)
      .send({ name: " New name " });

    expect(res.status).toBe(200);
    expect(res.body.board.name).toBe("New name");
    expect(boardService.renameBoard).toHaveBeenCalledWith(BOARD_ID, "New name", "owner");
  });

  it.each(["editor", "viewer"])("refuses a %s with 403", async (role) => {
    const { app, auth, boardService } = build({ roles: { [BOARD_ID]: role } });
    const res = await request(app)
      .patch(`/api/boards/${BOARD_ID}`)
      .set(auth)
      .send({ name: "Hijack" });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(boardService.renameBoard).not.toHaveBeenCalled();
  });

  it("refuses a stranger with 404", async () => {
    const { app, auth } = build({ roles: {} });
    const res = await request(app).patch(`/api/boards/${BOARD_ID}`).set(auth).send({ name: "x" });
    expect(res.status).toBe(404);
  });

  it("rejects a blank or missing name", async () => {
    const { app, auth, boardService } = build({ roles: { [BOARD_ID]: "owner" } });
    for (const body of [{}, { name: "" }, { name: "   " }]) {
      const res = await request(app).patch(`/api/boards/${BOARD_ID}`).set(auth).send(body);
      expect(res.status).toBe(400);
    }
    expect(boardService.renameBoard).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/boards/:boardId - owner only", () => {
  it("deletes for the owner and answers 204", async () => {
    const { app, auth, boardService } = build({ roles: { [BOARD_ID]: "owner" } });
    const res = await request(app).delete(`/api/boards/${BOARD_ID}`).set(auth);

    expect(res.status).toBe(204);
    expect(boardService.deleteBoard).toHaveBeenCalledWith(BOARD_ID);
  });

  it.each(["editor", "viewer"])("refuses a %s with 403", async (role) => {
    const { app, auth, boardService } = build({ roles: { [BOARD_ID]: role } });
    const res = await request(app).delete(`/api/boards/${BOARD_ID}`).set(auth);

    expect(res.status).toBe(403);
    expect(boardService.deleteBoard).not.toHaveBeenCalled();
  });

  it("refuses a stranger with 404", async () => {
    const { app, auth, boardService } = build({ roles: {} });
    const res = await request(app).delete(`/api/boards/${BOARD_ID}`).set(auth);

    expect(res.status).toBe(404);
    expect(boardService.deleteBoard).not.toHaveBeenCalled();
  });
});

describe("POST /api/boards/:boardId/leave", () => {
  it.each(["editor", "viewer"])("lets a %s leave", async (role) => {
    const { app, auth, boardService } = build({ roles: { [BOARD_ID]: role } });
    const res = await request(app).post(`/api/boards/${BOARD_ID}/leave`).set(auth);

    expect(res.status).toBe(204);
    expect(boardService.leaveBoard).toHaveBeenCalledWith(expect.objectContaining({ role }));
  });

  it("passes the owner's refusal through as 400 OWNER_CANNOT_LEAVE", async () => {
    const boardService = fakeBoardService({
      leaveBoard: vi.fn(async () => {
        throw new AppError(400, "OWNER_CANNOT_LEAVE", "The owner cannot leave a board.");
      }),
    });
    const { app, auth } = build({ roles: { [BOARD_ID]: "owner" }, boardService });
    const res = await request(app).post(`/api/boards/${BOARD_ID}/leave`).set(auth);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("OWNER_CANNOT_LEAVE");
  });

  it("refuses a stranger with 404", async () => {
    const { app, auth } = build({ roles: {} });
    const res = await request(app).post(`/api/boards/${BOARD_ID}/leave`).set(auth);
    expect(res.status).toBe(404);
  });
});
