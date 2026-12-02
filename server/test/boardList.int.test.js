// Integration tests for the dashboard board list: the real service and routes against MongoDB.
//
// Runs only when MONGODB_TEST_URI is set (server/.env). It empties the users, boards and
// memberships collections before every test, so it REFUSES to run unless the database name
// contains "test".
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { Board, initModels, Invite, Membership, RefreshToken, User } from "../src/models/index.js";
import { HIGH_LIMITS, testEnv, testLogger } from "./helpers.js";

const TEST_URI = process.env.MONGODB_TEST_URI;

describe.skipIf(!TEST_URI)("dashboard board list against MongoDB (integration)", () => {
  const env = testEnv();
  let app;

  beforeAll(async () => {
    await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
    if (!/test/i.test(mongoose.connection.name)) {
      const name = mongoose.connection.name;
      await mongoose.disconnect();
      throw new Error(`Refusing to run: database "${name}" does not look like a test database.`);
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
    await Promise.all([
      User.deleteMany({}),
      RefreshToken.deleteMany({}),
      Board.deleteMany({}),
      Membership.deleteMany({}),
      Invite.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  // --- small helpers so each test reads like a story -------------------------------------------

  let userCounter = 0;

  async function newUser(name = "User") {
    userCounter += 1;
    const res = await request(app)
      .post("/api/auth/register")
      .send({
        email: `user${userCounter}@example.com`,
        password: "hunter2hunter",
        displayName: name,
      });
    return { id: res.body.user.id, auth: { Authorization: `Bearer ${res.body.accessToken}` } };
  }

  async function createBoardAs(user, name = "Board") {
    const res = await request(app).post("/api/boards").set(user.auth).send({ name });
    return res.body.board;
  }

  /** Put `user` on `board` with a role, directly in the database (as if an invite had been used). */
  const addMember = (board, user, role) =>
    Membership.create({ boardId: board.id, userId: user.id, role });

  /** Pretend `user` last opened `board` at a given time, so tests control the order. */
  const openedAt = (board, user, isoTime) =>
    Membership.updateOne(
      { boardId: board.id, userId: user.id },
      { lastOpenedAt: new Date(isoTime) },
    );

  const list = (user, query = {}) => request(app).get("/api/boards").query(query).set(user.auth);
  const namesOf = (res) => res.body.items.map((item) => item.name);

  // --- AC-10 -------------------------------------------------------------------------------------

  describe("AC-10: boards I own and boards I joined", () => {
    it("lists two owned boards and one joined board with the right roles", async () => {
      const maya = await newUser("Maya");
      const sam = await newUser("Sam");
      await createBoardAs(maya, "Mine one");
      await createBoardAs(maya, "Mine two");
      const samsBoard = await createBoardAs(sam, "Sam's board");
      await addMember(samsBoard, maya, "viewer");

      const res = await list(maya);

      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(3);
      const roleOf = (name) => res.body.items.find((item) => item.name === name).role;
      expect(roleOf("Mine one")).toBe("owner");
      expect(roleOf("Mine two")).toBe("owner");
      expect(roleOf("Sam's board")).toBe("viewer");
    });

    it("the Owned tab shows only boards I created", async () => {
      const maya = await newUser();
      const sam = await newUser();
      await createBoardAs(maya, "Mine one");
      await createBoardAs(maya, "Mine two");
      await addMember(await createBoardAs(sam, "Sam's board"), maya, "editor");

      const res = await list(maya, { filter: "owned" });

      expect(namesOf(res).sort()).toEqual(["Mine one", "Mine two"]);
    });

    it("the Joined tab shows only boards I was invited to (editor and viewer alike)", async () => {
      const maya = await newUser();
      const sam = await newUser();
      await createBoardAs(maya, "Mine one");
      await addMember(await createBoardAs(sam, "As editor"), maya, "editor");
      await addMember(await createBoardAs(sam, "As viewer"), maya, "viewer");

      const res = await list(maya, { filter: "joined" });

      expect(namesOf(res).sort()).toEqual(["As editor", "As viewer"]);
    });
  });

  // --- what each item contains -------------------------------------------------------------------

  describe("each board in the list", () => {
    it("shows the owner's name, the member count and the dates", async () => {
      const maya = await newUser("Maya");
      const sam = await newUser("Sam");
      const alex = await newUser("Alex");
      const board = await createBoardAs(sam, "Sam's board");
      await addMember(board, maya, "viewer");
      await addMember(board, alex, "editor");

      const [item] = (await list(maya)).body.items;

      expect(item).toEqual({
        id: board.id,
        name: "Sam's board",
        role: "viewer",
        ownerName: "Sam",
        memberCount: 3, // Sam, Maya, Alex
        lastActivityAt: expect.any(String),
        lastOpenedAt: expect.any(String),
      });
    });

    it("never reveals emails or other people's roles", async () => {
      const maya = await newUser();
      const sam = await newUser();
      await addMember(await createBoardAs(sam), maya, "viewer");

      const body = JSON.stringify((await list(maya)).body);

      expect(body).not.toMatch(/email|passwordHash|example\.com/);
    });

    it("only lists boards the user belongs to - never other people's", async () => {
      const maya = await newUser();
      const sam = await newUser();
      await createBoardAs(maya, "Mine");
      await createBoardAs(sam, "Not mine");

      expect(namesOf(await list(maya))).toEqual(["Mine"]);
      expect(namesOf(await list(sam))).toEqual(["Not mine"]);
    });

    it("is empty for a user with no boards", async () => {
      const maya = await newUser();
      const res = await list(maya);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [], nextCursor: null });
    });

    it("hides a board that is half-deleted (membership left behind, board gone)", async () => {
      const maya = await newUser();
      const gone = await createBoardAs(maya, "Gone");
      await createBoardAs(maya, "Still here");
      await Board.deleteOne({ _id: gone.id });

      expect(namesOf(await list(maya))).toEqual(["Still here"]);
    });

    it("drops a board from the list once it is deleted, left or the user is removed", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const deleted = await createBoardAs(maya, "Deleted");
      const left = await createBoardAs(sam, "Left");
      const removed = await createBoardAs(sam, "Removed");
      await addMember(left, maya, "viewer");
      await addMember(removed, maya, "viewer");

      await request(app).delete(`/api/boards/${deleted.id}`).set(maya.auth);
      await request(app).post(`/api/boards/${left.id}/leave`).set(maya.auth);
      await request(app).delete(`/api/boards/${removed.id}/members/${maya.id}`).set(sam.auth);

      expect(namesOf(await list(maya))).toEqual([]);
    });
  });

  // --- order -------------------------------------------------------------------------------------

  describe("order", () => {
    it("puts the most recently opened board first", async () => {
      const maya = await newUser();
      const a = await createBoardAs(maya, "A");
      const b = await createBoardAs(maya, "B");
      const c = await createBoardAs(maya, "C");
      await openedAt(a, maya, "2026-01-01T10:00:00Z");
      await openedAt(b, maya, "2026-03-01T10:00:00Z");
      await openedAt(c, maya, "2026-02-01T10:00:00Z");

      expect(namesOf(await list(maya))).toEqual(["B", "C", "A"]);
    });

    it("moves a board to the top when it is opened", async () => {
      const maya = await newUser();
      const a = await createBoardAs(maya, "A");
      await createBoardAs(maya, "B");
      await openedAt(a, maya, "2026-01-01T10:00:00Z");
      expect(namesOf(await list(maya))[0]).toBe("B");

      await request(app).get(`/api/boards/${a.id}`).set(maya.auth); // opening it updates lastOpenedAt

      expect(namesOf(await list(maya))[0]).toBe("A");
    });
  });

  // --- search ------------------------------------------------------------------------------------

  describe("search", () => {
    it("finds boards whose name contains the text, ignoring upper/lower case", async () => {
      const maya = await newUser();
      await createBoardAs(maya, "Sprint planning");
      await createBoardAs(maya, "Weekly SPRINT review");
      await createBoardAs(maya, "Holiday ideas");

      const res = await list(maya, { q: "sprint" });

      expect(namesOf(res).sort()).toEqual(["Sprint planning", "Weekly SPRINT review"]);
    });

    it("takes the text literally: special characters are not patterns", async () => {
      const maya = await newUser();
      await createBoardAs(maya, "a.b notes");
      await createBoardAs(maya, "axb notes");
      await createBoardAs(maya, "(draft) [v2]");

      expect(namesOf(await list(maya, { q: "a.b" }))).toEqual(["a.b notes"]);
      expect(namesOf(await list(maya, { q: ".*" }))).toEqual([]); // not "match everything"
      expect(namesOf(await list(maya, { q: "(draft) [v2]" }))).toEqual(["(draft) [v2]"]);
    });

    it("combines with the tabs", async () => {
      const maya = await newUser();
      const sam = await newUser();
      await createBoardAs(maya, "Sprint mine");
      await addMember(await createBoardAs(sam, "Sprint theirs"), maya, "viewer");

      expect(namesOf(await list(maya, { q: "sprint", filter: "owned" }))).toEqual(["Sprint mine"]);
      expect(namesOf(await list(maya, { q: "sprint", filter: "joined" }))).toEqual([
        "Sprint theirs",
      ]);
    });

    it("returns an empty list (not an error) when nothing matches", async () => {
      const maya = await newUser();
      await createBoardAs(maya, "Sprint");

      const res = await list(maya, { q: "zzz" });

      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([]);
    });

    it("cannot be turned into a database query by q[$regex]=... (NoSQL injection attempt)", async () => {
      const maya = await newUser();
      await createBoardAs(maya, "Alpha");
      await createBoardAs(maya, "Beta");

      // If this were read as { $regex: "^A" } only "Alpha" would come back. It is ignored instead,
      // so the answer is the plain, unfiltered list.
      const res = await request(app).get("/api/boards?q[$regex]=^A").set(maya.auth);

      expect(res.status).toBe(200);
      expect(namesOf(res).sort()).toEqual(["Alpha", "Beta"]);
    });
  });

  // --- paging ------------------------------------------------------------------------------------

  describe("paging with a cursor", () => {
    async function makeBoards(user, count) {
      const boards = [];
      for (let i = 1; i <= count; i++) {
        const board = await createBoardAs(user, `Board ${i}`);
        await openedAt(board, user, `2026-01-${String(i).padStart(2, "0")}T10:00:00Z`);
        boards.push(board);
      }
      return boards;
    }

    it("returns pages that together contain every board exactly once, newest first", async () => {
      const maya = await newUser();
      await makeBoards(maya, 5);

      const first = await list(maya, { limit: 2 });
      const second = await list(maya, { limit: 2, cursor: first.body.nextCursor });
      const third = await list(maya, { limit: 2, cursor: second.body.nextCursor });

      expect(namesOf(first)).toEqual(["Board 5", "Board 4"]);
      expect(namesOf(second)).toEqual(["Board 3", "Board 2"]);
      expect(namesOf(third)).toEqual(["Board 1"]);
      expect(first.body.nextCursor).toBeTruthy();
      expect(second.body.nextCursor).toBeTruthy();
      expect(third.body.nextCursor).toBeNull(); // the last page says so
    });

    it("has no next page when the boards exactly fill the page", async () => {
      const maya = await newUser();
      await makeBoards(maya, 2);

      const res = await list(maya, { limit: 2 });

      expect(res.body.items).toHaveLength(2);
      expect(res.body.nextCursor).toBeNull();
    });

    it("keeps a stable order for boards opened at exactly the same moment", async () => {
      const maya = await newUser();
      const boards = [];
      for (let i = 1; i <= 5; i++) boards.push(await createBoardAs(maya, `Tie ${i}`));
      for (const board of boards) await openedAt(board, maya, "2026-05-05T10:00:00Z");

      const seen = [];
      let cursor;
      do {
        const res = await list(maya, { limit: 2, cursor });
        seen.push(...namesOf(res));
        cursor = res.body.nextCursor ?? undefined;
      } while (cursor);

      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5); // none skipped, none repeated
    });

    it("does not skip or repeat a board when one is opened between two page requests", async () => {
      const maya = await newUser();
      const boards = await makeBoards(maya, 4);

      const first = await list(maya, { limit: 2 }); // Board 4, Board 3
      await request(app).get(`/api/boards/${boards[0].id}`).set(maya.auth); // opens "Board 1": it jumps to the top
      const second = await list(maya, { limit: 2, cursor: first.body.nextCursor });

      expect([...namesOf(first), ...namesOf(second)]).toEqual(["Board 4", "Board 3", "Board 2"]);
    });

    it("pages through the filtered list too", async () => {
      const maya = await newUser();
      const sam = await newUser();
      for (let i = 1; i <= 3; i++) await createBoardAs(maya, `Mine ${i}`);
      for (let i = 1; i <= 3; i++)
        await addMember(await createBoardAs(sam, `Theirs ${i}`), maya, "viewer");

      const first = await list(maya, { filter: "joined", limit: 2 });
      const second = await list(maya, {
        filter: "joined",
        limit: 2,
        cursor: first.body.nextCursor,
      });

      const names = [...namesOf(first), ...namesOf(second)];
      expect(names).toHaveLength(3);
      expect(names.every((name) => name.startsWith("Theirs"))).toBe(true);
    });

    it("rejects a cursor that is not one we handed out (400)", async () => {
      const maya = await newUser();
      await createBoardAs(maya);

      for (const cursor of ["garbage", Buffer.from("{}").toString("base64url")]) {
        const res = await list(maya, { cursor });
        expect(res.status).toBe(400);
        expect(res.body.error.details[0].path).toBe("cursor");
      }
    });

    it("never returns more than the limit, and the limit is capped at 50", async () => {
      const maya = await newUser();
      await makeBoards(maya, 3);

      expect((await list(maya, { limit: 1 })).body.items).toHaveLength(1);
      expect((await list(maya, { limit: 51 })).status).toBe(400);
    });
  });

  // --- access ------------------------------------------------------------------------------------

  describe("access", () => {
    it("requires a signed-in user", async () => {
      const res = await request(app).get("/api/boards");
      expect(res.status).toBe(401);
    });

    it("ignores a user id in the query: you can only ever list your own boards", async () => {
      const maya = await newUser();
      const sam = await newUser();
      await createBoardAs(sam, "Sam's secret board");

      const res = await request(app).get(`/api/boards?userId=${sam.id}`).set(maya.auth);

      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([]);
    });
  });
});
