// Route-level tests for GET /api/boards (the dashboard list), using a fake service (no database).
// They check authentication and how the query string is read and validated.
// The real list behaviour is covered by boardList.int.test.js.
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { HIGH_LIMITS, testEnv, testLogger } from "./helpers.js";

const USER_ID = "665f1c2e9b1d8a00aaaaaaaa";

function build({ db = "up" } = {}) {
  const env = testEnv();
  const boardListService = {
    listMyBoards: vi.fn(async () => ({
      items: [{ id: "b1", name: "Plan", role: "owner" }],
      nextCursor: null,
    })),
  };
  const app = createApp({
    env,
    logger: testLogger(env),
    getDbStatus: () => db,
    boardListService,
    limits: HIGH_LIMITS,
    authService: {},
  });
  const auth = {
    Authorization: `Bearer ${signAccessToken({ _id: USER_ID, displayName: "Maya" }, env)}`,
  };
  return { app, auth, boardListService };
}

describe("GET /api/boards", () => {
  it("requires a signed-in user", async () => {
    const { app, boardListService } = build();
    const res = await request(app).get("/api/boards");

    expect(res.status).toBe(401);
    expect(boardListService.listMyBoards).not.toHaveBeenCalled();
  });

  it("answers 503 when the database is down", async () => {
    const { app, auth } = build({ db: "down" });
    expect((await request(app).get("/api/boards").set(auth)).status).toBe(503);
  });

  it("lists the signed-in user's boards, applying the defaults", async () => {
    const { app, auth, boardListService } = build();
    const res = await request(app).get("/api/boards").set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [{ id: "b1", name: "Plan", role: "owner" }],
      nextCursor: null,
    });
    // The user id comes from the login token - never from the query string.
    expect(boardListService.listMyBoards).toHaveBeenCalledWith(USER_ID, {
      filter: "all",
      limit: 20,
    });
  });

  it("reads the filter, search text, limit and cursor from the query string", async () => {
    const { app, auth, boardListService } = build();
    await request(app)
      .get("/api/boards")
      .query({ filter: "owned", q: "  sprint ", limit: "5", cursor: "abc" })
      .set(auth);

    expect(boardListService.listMyBoards).toHaveBeenCalledWith(USER_ID, {
      filter: "owned",
      q: "sprint",
      limit: 5,
      cursor: "abc",
    });
  });

  it("ignores someone else's user id passed in the query", async () => {
    const { app, auth, boardListService } = build();
    await request(app).get("/api/boards?userId=665f1c2e9b1d8a00bbbbbbbb&ownerId=x").set(auth);

    expect(boardListService.listMyBoards.mock.calls[0][0]).toBe(USER_ID);
    expect(boardListService.listMyBoards.mock.calls[0][1]).toEqual({ filter: "all", limit: 20 });
  });

  it("never turns q[$ne]=x into a database operator: it is just an unknown field and is dropped", async () => {
    // Express reads "q[$ne]" as one plain key (it does not build nested objects), and the schema
    // would reject an object anyway - so the search text stays "no search".
    const { app, auth, boardListService } = build();
    const res = await request(app).get("/api/boards?q[$ne]=x&q[$regex]=.*").set(auth);

    expect(res.status).toBe(200);
    expect(boardListService.listMyBoards.mock.calls[0][1]).toEqual({ filter: "all", limit: 20 });
  });

  it.each([
    ["an unknown filter", "filter=everything"],
    ["a repeated filter", "filter=all&filter=owned"],
    ["a limit of 0", "limit=0"],
    ["a limit above 50", "limit=51"],
    ["a limit that is not a number", "limit=abc"],
    ["a fractional limit", "limit=2.5"],
    ["search text that is too long", `q=${"a".repeat(81)}`],
    ["a cursor that is too long", `cursor=${"x".repeat(201)}`],
  ])("rejects %s with 400", async (name, query) => {
    const { app, auth, boardListService } = build();
    const res = await request(app).get(`/api/boards?${query}`).set(auth);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(boardListService.listMyBoards).not.toHaveBeenCalled();
  });
});
