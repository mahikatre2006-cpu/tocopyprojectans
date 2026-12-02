// Integration tests for boards: the real service and routes against a real MongoDB.
//
// Runs only when MONGODB_TEST_URI is set (server/.env). It empties the users, boards and
// memberships collections before every test, so it REFUSES to run unless the database name
// contains "test".
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { Board, initModels, Membership, RefreshToken, User } from "../src/models/index.js";
import { HIGH_LIMITS, testEnv, testLogger } from "./helpers.js";

const TEST_URI = process.env.MONGODB_TEST_URI;

describe.skipIf(!TEST_URI)("boards against MongoDB (integration)", () => {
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
    ]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  // --- small helpers so each test reads like a story -------------------------------------------

  let userCounter = 0;

  /** Register a fresh user through the real API and return what we need to act as them. */
  async function newUser(name = "User") {
    userCounter += 1;
    const res = await request(app)
      .post("/api/auth/register")
      .send({
        email: `user${userCounter}@example.com`,
        password: "hunter2hunter",
        displayName: name,
      });
    return {
      id: res.body.user.id,
      auth: { Authorization: `Bearer ${res.body.accessToken}` },
    };
  }

  /** Create a board as `user` through the API. */
  async function createBoardAs(user, name = "Sprint planning") {
    const res = await request(app).post("/api/boards").set(user.auth).send({ name });
    return res.body.board;
  }

  /** Give `user` a role on a board directly in the database (invites arrive in M3). */
  const addMember = (boardId, user, role) => Membership.create({ boardId, userId: user.id, role });

  // --- create ----------------------------------------------------------------------------------

  describe("creating a board", () => {
    it("creates the board and makes the creator its owner", async () => {
      const maya = await newUser("Maya");
      const res = await request(app)
        .post("/api/boards")
        .set(maya.auth)
        .send({ name: "Sprint planning" });

      expect(res.status).toBe(201);
      expect(res.body.board).toMatchObject({
        name: "Sprint planning",
        role: "owner",
        ownerId: maya.id,
      });

      const membership = await Membership.findOne({ boardId: res.body.board.id }).lean();
      expect(String(membership.userId)).toBe(maya.id);
      expect(membership.role).toBe("owner");
    });

    it("trims the name and falls back to 'Untitled board'", async () => {
      const maya = await newUser();
      const trimmed = await request(app)
        .post("/api/boards")
        .set(maya.auth)
        .send({ name: "  Plan  " });
      const unnamed = await request(app).post("/api/boards").set(maya.auth).send({});
      const blank = await request(app).post("/api/boards").set(maya.auth).send({ name: "   " });

      expect(trimmed.body.board.name).toBe("Plan");
      expect(unnamed.body.board.name).toBe("Untitled board");
      expect(blank.body.board.name).toBe("Untitled board");
    });

    it("stores exactly one owner membership per board", async () => {
      const maya = await newUser();
      await createBoardAs(maya);
      expect(await Membership.countDocuments({ role: "owner" })).toBe(1);
    });

    it("ignores an ownerId sent by the client", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const res = await request(app)
        .post("/api/boards")
        .set(maya.auth)
        .send({ name: "Mine", ownerId: sam.id });

      expect(res.body.board.ownerId).toBe(maya.id);
    });

    it("creates the unique one-membership-per-user-per-board index", async () => {
      const indexes = await Membership.collection.indexes();
      expect(indexes.some((i) => i.key.boardId === 1 && i.key.userId === 1 && i.unique)).toBe(true);
    });

    it("refuses to add the same user to a board twice", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      await expect(addMember(board.id, maya, "viewer")).rejects.toMatchObject({ code: 11000 });
    });
  });

  // --- read ------------------------------------------------------------------------------------

  describe("opening a board", () => {
    it("shows a member the board with their own role", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board.id, sam, "viewer");

      const asOwner = await request(app).get(`/api/boards/${board.id}`).set(maya.auth);
      const asViewer = await request(app).get(`/api/boards/${board.id}`).set(sam.auth);

      expect(asOwner.body.board.role).toBe("owner");
      expect(asViewer.body.board.role).toBe("viewer");
      expect(asViewer.body.board.name).toBe("Sprint planning");
    });

    it("answers a stranger with the same 404 as a board that does not exist", async () => {
      const maya = await newUser();
      const stranger = await newUser();
      const board = await createBoardAs(maya);

      const real = await request(app).get(`/api/boards/${board.id}`).set(stranger.auth);
      const missing = await request(app)
        .get("/api/boards/665f1c2e9b1d8a0012345678")
        .set(stranger.auth);

      expect(real.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(real.body).toEqual(missing.body);
    });

    it("answers a malformed id with 404", async () => {
      const maya = await newUser();
      const res = await request(app).get("/api/boards/not-an-id").set(maya.auth);
      expect(res.status).toBe(404);
    });

    it("remembers when the member last opened the board", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const before = (await Membership.findOne({ boardId: board.id })).lastOpenedAt;

      await new Promise((resolve) => setTimeout(resolve, 20));
      await request(app).get(`/api/boards/${board.id}`).set(maya.auth);

      const after = (await Membership.findOne({ boardId: board.id })).lastOpenedAt;
      expect(after.getTime()).toBeGreaterThan(before.getTime());
    });

    it("cleans up a leftover membership whose board no longer exists", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      await Board.deleteOne({ _id: board.id }); // simulate a delete that stopped half-way

      const res = await request(app).get(`/api/boards/${board.id}`).set(maya.auth);

      expect(res.status).toBe(404);
      expect(await Membership.countDocuments({ boardId: board.id })).toBe(0);
    });
  });

  // --- rename ----------------------------------------------------------------------------------

  describe("renaming a board", () => {
    it("lets the owner rename it", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);

      const res = await request(app)
        .patch(`/api/boards/${board.id}`)
        .set(maya.auth)
        .send({ name: "  Retro  " });

      expect(res.status).toBe(200);
      expect(res.body.board.name).toBe("Retro");
      expect((await Board.findById(board.id)).name).toBe("Retro");
    });

    it("does not let an editor or viewer rename it (403) and leaves the name alone", async () => {
      const maya = await newUser();
      const editor = await newUser();
      const viewer = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board.id, editor, "editor");
      await addMember(board.id, viewer, "viewer");

      for (const person of [editor, viewer]) {
        const res = await request(app)
          .patch(`/api/boards/${board.id}`)
          .set(person.auth)
          .send({ name: "Hijacked" });
        expect(res.status).toBe(403);
      }
      expect((await Board.findById(board.id)).name).toBe("Sprint planning");
    });

    it("does not let a stranger rename it (404)", async () => {
      const maya = await newUser();
      const stranger = await newUser();
      const board = await createBoardAs(maya);

      const res = await request(app)
        .patch(`/api/boards/${board.id}`)
        .set(stranger.auth)
        .send({ name: "Hijacked" });

      expect(res.status).toBe(404);
      expect((await Board.findById(board.id)).name).toBe("Sprint planning");
    });

    it("rejects a blank name", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const res = await request(app)
        .patch(`/api/boards/${board.id}`)
        .set(maya.auth)
        .send({ name: " " });
      expect(res.status).toBe(400);
    });
  });

  // --- delete ----------------------------------------------------------------------------------

  describe("deleting a board", () => {
    it("removes the board and every membership, for everyone", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board.id, sam, "editor");

      const res = await request(app).delete(`/api/boards/${board.id}`).set(maya.auth);

      expect(res.status).toBe(204);
      expect(await Board.countDocuments({ _id: board.id })).toBe(0);
      expect(await Membership.countDocuments({ boardId: board.id })).toBe(0);
      expect((await request(app).get(`/api/boards/${board.id}`).set(maya.auth)).status).toBe(404);
      expect((await request(app).get(`/api/boards/${board.id}`).set(sam.auth)).status).toBe(404);
    });

    it("leaves other boards untouched", async () => {
      const maya = await newUser();
      const keep = await createBoardAs(maya, "Keep me");
      const remove = await createBoardAs(maya, "Remove me");

      await request(app).delete(`/api/boards/${remove.id}`).set(maya.auth);

      expect((await request(app).get(`/api/boards/${keep.id}`).set(maya.auth)).status).toBe(200);
    });

    it("does not let an editor or viewer delete it (403)", async () => {
      const maya = await newUser();
      const editor = await newUser();
      const viewer = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board.id, editor, "editor");
      await addMember(board.id, viewer, "viewer");

      for (const person of [editor, viewer]) {
        expect((await request(app).delete(`/api/boards/${board.id}`).set(person.auth)).status).toBe(
          403,
        );
      }
      expect(await Board.countDocuments({ _id: board.id })).toBe(1);
    });

    it("does not let a stranger delete it (404)", async () => {
      const maya = await newUser();
      const stranger = await newUser();
      const board = await createBoardAs(maya);

      expect((await request(app).delete(`/api/boards/${board.id}`).set(stranger.auth)).status).toBe(
        404,
      );
      expect(await Board.countDocuments({ _id: board.id })).toBe(1);
    });

    it("answers 404 when deleting a board that is already gone", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      await request(app).delete(`/api/boards/${board.id}`).set(maya.auth);

      expect((await request(app).delete(`/api/boards/${board.id}`).set(maya.auth)).status).toBe(
        404,
      );
    });
  });

  // --- leave -----------------------------------------------------------------------------------

  describe("leaving a board", () => {
    it.each(["editor", "viewer"])("lets a %s leave, and then they have no access", async (role) => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board.id, sam, role);

      const res = await request(app).post(`/api/boards/${board.id}/leave`).set(sam.auth);

      expect(res.status).toBe(204);
      expect((await request(app).get(`/api/boards/${board.id}`).set(sam.auth)).status).toBe(404);
      // The board and the owner are unaffected.
      expect((await request(app).get(`/api/boards/${board.id}`).set(maya.auth)).status).toBe(200);
    });

    it("does not let the owner leave (400 OWNER_CANNOT_LEAVE)", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);

      const res = await request(app).post(`/api/boards/${board.id}/leave`).set(maya.auth);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("OWNER_CANNOT_LEAVE");
      expect(await Membership.countDocuments({ boardId: board.id, role: "owner" })).toBe(1);
    });

    it("answers a stranger with 404", async () => {
      const maya = await newUser();
      const stranger = await newUser();
      const board = await createBoardAs(maya);

      expect(
        (await request(app).post(`/api/boards/${board.id}/leave`).set(stranger.auth)).status,
      ).toBe(404);
    });
  });
});
