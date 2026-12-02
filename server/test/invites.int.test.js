// Integration tests for invites, joining and member management: the real services and routes
// against a real MongoDB.
//
// Runs only when MONGODB_TEST_URI is set (server/.env). It empties the users, boards, memberships
// and invites collections before every test, so it REFUSES to run unless the database name
// contains "test".
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { Board, initModels, Invite, Membership, RefreshToken, User } from "../src/models/index.js";
import { HIGH_LIMITS, testEnv, testLogger } from "./helpers.js";

const TEST_URI = process.env.MONGODB_TEST_URI;
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{10}$/;

describe.skipIf(!TEST_URI)("invites and members against MongoDB (integration)", () => {
  const env = testEnv();
  // Spies that record what the live-session layer (M8) will later be told.
  const realtime = {
    boardRenamed: vi.fn(),
    boardDeleted: vi.fn(),
    memberLeft: vi.fn(),
    memberRoleChanged: vi.fn(),
    memberRemoved: vi.fn(),
  };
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
      realtime,
    });
  });

  beforeEach(async () => {
    vi.clearAllMocks();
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

  /** Register a fresh user through the real API. */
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

  async function createBoardAs(user, name = "Sprint planning") {
    const res = await request(app).post("/api/boards").set(user.auth).send({ name });
    return res.body.board;
  }

  /** Create an invite as the board's owner and return it (including its secret code). */
  async function createInvite(owner, board, options = { role: "editor" }) {
    const res = await request(app)
      .post(`/api/boards/${board.id}/invites`)
      .set(owner.auth)
      .send(options);
    expect(res.status).toBe(201);
    return res.body.invite;
  }

  const redeem = (user, code) => request(app).post(`/api/invites/${code}/join`).set(user.auth);
  const preview = (user, code) => request(app).get(`/api/invites/${code}`).set(user.auth);
  const openBoard = (user, board) => request(app).get(`/api/boards/${board.id}`).set(user.auth);
  const membershipOf = (user, board) => Membership.findOne({ boardId: board.id, userId: user.id });
  const useCountOf = async (invite) => (await Invite.findById(invite.id)).useCount;
  const addMember = (board, user, role) =>
    Membership.create({ boardId: board.id, userId: user.id, role });

  // --- creating invites --------------------------------------------------------------------------

  describe("creating an invite", () => {
    it("makes a random 10-character code and a shareable link", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);

      const invite = await createInvite(maya, board, { role: "viewer" });

      expect(invite.code).toMatch(CODE_PATTERN);
      expect(invite.link).toBe(`http://localhost:5173/join/${invite.code}`);
      expect(invite.role).toBe("viewer");
      expect(invite.status).toBe("active");
      expect(invite.useCount).toBe(0);
      expect(invite.maxUses).toBeNull();
    });

    it("expires after 7 days unless told otherwise", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);

      const invite = await createInvite(maya, board, { role: "viewer" });

      const days = (new Date(invite.expiresAt) - Date.now()) / (24 * 60 * 60 * 1000);
      expect(days).toBeGreaterThan(6.99);
      expect(days).toBeLessThan(7.01);
    });

    it("can be set to never expire, and to a maximum number of uses", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);

      const invite = await createInvite(maya, board, {
        role: "editor",
        expiresInDays: null,
        maxUses: 5,
      });

      expect(invite.expiresAt).toBeNull();
      expect(invite.maxUses).toBe(5);
    });

    it("never produces the same code twice", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invites = await Promise.all(
        Array.from({ length: 20 }, () => createInvite(maya, board, { role: "viewer" })),
      );
      expect(new Set(invites.map((i) => i.code)).size).toBe(20);
    });

    it("has a unique index on the code (the database refuses duplicates)", async () => {
      const indexes = await Invite.collection.indexes();
      expect(indexes.some((i) => i.key.code === 1 && i.unique)).toBe(true);
    });

    it("only the owner may create invites (editor/viewer 403, stranger 404)", async () => {
      const maya = await newUser();
      const editor = await newUser();
      const viewer = await newUser();
      const stranger = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, editor, "editor");
      await addMember(board, viewer, "viewer");

      const create = (user) =>
        request(app)
          .post(`/api/boards/${board.id}/invites`)
          .set(user.auth)
          .send({ role: "viewer" });

      expect((await create(editor)).status).toBe(403);
      expect((await create(viewer)).status).toBe(403);
      expect((await create(stranger)).status).toBe(404);
      expect(await Invite.countDocuments()).toBe(0);
    });
  });

  // --- listing and revoking ----------------------------------------------------------------------

  describe("listing and revoking invites", () => {
    it("shows each invite's status: active, expired, revoked, exhausted", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);

      const active = await createInvite(maya, board, { role: "viewer" });
      const expired = await createInvite(maya, board, { role: "viewer" });
      const revoked = await createInvite(maya, board, { role: "viewer" });
      const exhausted = await createInvite(maya, board, { role: "viewer", maxUses: 1 });

      await Invite.updateOne({ _id: expired.id }, { expiresAt: new Date(Date.now() - 1000) });
      await request(app).delete(`/api/boards/${board.id}/invites/${revoked.id}`).set(maya.auth);
      await redeem(sam, exhausted.code);

      const res = await request(app).get(`/api/boards/${board.id}/invites`).set(maya.auth);
      const statusOf = (invite) => res.body.invites.find((i) => i.id === invite.id).status;

      expect(res.status).toBe(200);
      expect(res.body.invites).toHaveLength(4);
      expect(statusOf(active)).toBe("active");
      expect(statusOf(expired)).toBe("expired");
      expect(statusOf(revoked)).toBe("revoked");
      expect(statusOf(exhausted)).toBe("exhausted");
    });

    it("lists newest first and only that board's invites", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const other = await createBoardAs(maya, "Other board");
      const first = await createInvite(maya, board, { role: "viewer" });
      await new Promise((resolve) => setTimeout(resolve, 15));
      const second = await createInvite(maya, board, { role: "editor" });
      await createInvite(maya, other, { role: "viewer" });

      const res = await request(app).get(`/api/boards/${board.id}/invites`).set(maya.auth);

      expect(res.body.invites.map((i) => i.id)).toEqual([second.id, first.id]);
    });

    it("revoking stops new people using it, but members who joined keep their access", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const late = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "editor" });
      await redeem(sam, invite.code);

      const res = await request(app)
        .delete(`/api/boards/${board.id}/invites/${invite.id}`)
        .set(maya.auth);

      expect(res.status).toBe(204);
      const afterRevoke = await redeem(late, invite.code);
      expect(afterRevoke.status).toBe(410);
      expect(afterRevoke.body.error.code).toBe("INVITE_REVOKED");
      expect((await openBoard(sam, board)).status).toBe(200); // Sam is still in
    });

    it("revoking twice is harmless", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });
      const url = `/api/boards/${board.id}/invites/${invite.id}`;

      expect((await request(app).delete(url).set(maya.auth)).status).toBe(204);
      expect((await request(app).delete(url).set(maya.auth)).status).toBe(204);
    });

    it("cannot revoke another board's invite through your own board's URL", async () => {
      const maya = await newUser();
      const alex = await newUser();
      const mine = await createBoardAs(maya, "Mine");
      const alexsBoard = await createBoardAs(alex, "Alex's board");
      const alexsInvite = await createInvite(alex, alexsBoard, { role: "viewer" });

      // Maya owns "mine", so she passes the access check there - but the invite is not on that board.
      const res = await request(app)
        .delete(`/api/boards/${mine.id}/invites/${alexsInvite.id}`)
        .set(maya.auth);

      expect(res.status).toBe(404);
      expect((await Invite.findById(alexsInvite.id)).revokedAt).toBeNull();
    });

    it("answers 404 for an unknown or malformed invite id", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const revoke = (id) =>
        request(app).delete(`/api/boards/${board.id}/invites/${id}`).set(maya.auth);

      expect((await revoke("665f1c2e9b1d8a0012345678")).status).toBe(404);
      expect((await revoke("not-an-id")).status).toBe(404);
    });
  });

  // --- previewing --------------------------------------------------------------------------------

  describe("previewing an invite", () => {
    it("tells the visitor which board, who owns it and which role - and nothing else", async () => {
      const maya = await newUser("Maya");
      const sam = await newUser("Sam");
      const board = await createBoardAs(maya, "Sprint planning");
      const invite = await createInvite(maya, board, { role: "viewer" });

      const res = await preview(sam, invite.code);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        boardName: "Sprint planning",
        ownerName: "Maya",
        role: "viewer",
        alreadyMember: false,
        currentRole: null,
        boardId: null, // the board's id stays hidden until the visitor is actually a member
      });
    });

    it("accepts the code in lower case with dashes (as people type it)", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });
      const typed = `${invite.code.slice(0, 5)}-${invite.code.slice(5)}`.toLowerCase();

      expect((await preview(await newUser(), typed)).status).toBe(200);
    });

    it("says so when the visitor is already a member", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, sam, "viewer");
      const invite = await createInvite(maya, board, { role: "editor" });

      const res = await preview(sam, invite.code);

      expect(res.body).toMatchObject({
        alreadyMember: true,
        currentRole: "viewer",
        boardId: board.id,
      });
    });

    it("answers 404 for unknown and malformed codes - the same for both", async () => {
      const sam = await newUser();
      const unknown = await preview(sam, "AAAAAAAAAA");
      const malformed = await preview(sam, "nope");

      expect(unknown.status).toBe(404);
      expect(unknown.body.error.code).toBe("INVITE_INVALID");
      expect(malformed.status).toBe(404);
      expect(malformed.body).toEqual(unknown.body);
    });

    it("answers 410 with a specific reason for expired, revoked and used-up invites", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);

      const expired = await createInvite(maya, board, { role: "viewer" });
      await Invite.updateOne({ _id: expired.id }, { expiresAt: new Date(Date.now() - 1000) });

      const revoked = await createInvite(maya, board, { role: "viewer" });
      await request(app).delete(`/api/boards/${board.id}/invites/${revoked.id}`).set(maya.auth);

      const usedUp = await createInvite(maya, board, { role: "viewer", maxUses: 1 });
      await redeem(await newUser(), usedUp.code);

      const code = async (invite) => (await preview(sam, invite.code)).body.error;
      expect(await code(expired)).toMatchObject({ code: "INVITE_EXPIRED" });
      expect(await code(revoked)).toMatchObject({ code: "INVITE_REVOKED" });
      expect(await code(usedUp)).toMatchObject({ code: "INVITE_EXHAUSTED" });
      expect((await preview(sam, expired.code)).status).toBe(410);
    });

    it("requires a signed-in user", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });

      expect((await request(app).get(`/api/invites/${invite.code}`)).status).toBe(401);
    });
  });

  // --- using an invite (AC-01) -------------------------------------------------------------------

  describe("joining with an invite", () => {
    it("AC-01: an editor invite admits the user as an editor", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "editor" });

      const res = await redeem(sam, invite.code);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ boardId: board.id, role: "editor" });
      expect((await openBoard(sam, board)).body.board.role).toBe("editor");
    });

    it("AC-01: a viewer invite admits the user as a viewer (view-only)", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });

      const res = await redeem(sam, invite.code);

      expect(res.body.role).toBe("viewer");
      expect((await openBoard(sam, board)).body.board.role).toBe("viewer");
    });

    it("records the membership and counts one use", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });

      await redeem(sam, invite.code);

      const membership = await membershipOf(sam, board);
      expect(membership.role).toBe("viewer");
      expect(String(membership.joinedVia)).toBe(invite.id);
      expect(await useCountOf(invite)).toBe(1);
    });

    it("does not count a second use when the same person opens the link again", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });

      await redeem(sam, invite.code);
      const again = await redeem(sam, invite.code);

      expect(again.status).toBe(200);
      expect(again.body.role).toBe("viewer");
      expect(await useCountOf(invite)).toBe(1);
      expect(await Membership.countDocuments({ boardId: board.id, userId: sam.id })).toBe(1);
    });

    it("upgrades a viewer who opens an editor invite (and counts that use)", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, sam, "viewer");
      const invite = await createInvite(maya, board, { role: "editor" });

      const res = await redeem(sam, invite.code);

      expect(res.body.role).toBe("editor");
      expect((await membershipOf(sam, board)).role).toBe("editor");
      expect(await useCountOf(invite)).toBe(1);
      expect(realtime.memberRoleChanged).toHaveBeenCalledWith(board.id, sam.id, "editor");
    });

    it("never downgrades: an editor who opens a viewer invite stays an editor", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, sam, "editor");
      const invite = await createInvite(maya, board, { role: "viewer" });

      const res = await redeem(sam, invite.code);

      expect(res.body.role).toBe("editor");
      expect((await membershipOf(sam, board)).role).toBe("editor");
      expect(await useCountOf(invite)).toBe(0);
    });

    it("leaves the owner alone when they open their own invite", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "editor" });

      const res = await redeem(maya, invite.code);

      expect(res.body.role).toBe("owner");
      expect((await membershipOf(maya, board)).role).toBe("owner");
      expect(await Membership.countDocuments({ boardId: board.id })).toBe(1);
      expect(await useCountOf(invite)).toBe(0);
    });

    it("can be done by typing the room code (lower case, with a dash) at POST /api/join", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });
      const typed = `${invite.code.slice(0, 5)}-${invite.code.slice(5)}`.toLowerCase();

      const res = await request(app).post("/api/join").set(sam.auth).send({ code: typed });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ boardId: board.id, role: "viewer" });
    });

    it("refuses unknown codes (404) and unusable ones (410) without changing anything", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "editor" });
      await Invite.updateOne({ _id: invite.id }, { expiresAt: new Date(Date.now() - 1000) });

      expect((await redeem(sam, "AAAAAAAAAA")).status).toBe(404);
      const expired = await redeem(sam, invite.code);
      expect(expired.status).toBe(410);
      expect(expired.body.error.code).toBe("INVITE_EXPIRED");
      expect(await membershipOf(sam, board)).toBeNull();
    });

    it("lets exactly one of two people through when only one use is left", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer", maxUses: 1 });
      const [sam, alex] = [await newUser(), await newUser()];

      const results = await Promise.all([redeem(sam, invite.code), redeem(alex, invite.code)]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
      const loser = results.find((r) => r.status === 410);
      expect(loser.body.error.code).toBe("INVITE_EXHAUSTED");
      expect(await useCountOf(invite)).toBe(1);
      expect(await Membership.countDocuments({ boardId: board.id })).toBe(2); // owner + one joiner
    });

    it("stops after the maximum number of uses", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer", maxUses: 2 });

      const statuses = [];
      for (let i = 0; i < 3; i++)
        statuses.push((await redeem(await newUser(), invite.code)).status);

      expect(statuses).toEqual([200, 200, 410]);
      expect(await useCountOf(invite)).toBe(2);
    });

    it("does not charge an extra use when the same person joins twice at the same moment", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });

      const results = await Promise.all([redeem(sam, invite.code), redeem(sam, invite.code)]);

      expect(results.map((r) => r.status)).toEqual([200, 200]);
      expect(await Membership.countDocuments({ boardId: board.id, userId: sam.id })).toBe(1);
      expect(await useCountOf(invite)).toBe(1);
    });

    it("refuses new members once the board is full (422 BOARD_FULL)", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      await Membership.insertMany(
        Array.from({ length: 49 }, () => ({
          boardId: board.id,
          userId: new mongoose.Types.ObjectId(),
          role: "viewer",
        })),
      ); // owner + 49 = the 50-member limit
      const invite = await createInvite(maya, board, { role: "viewer" });

      const res = await redeem(await newUser(), invite.code);

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("BOARD_FULL");
      expect(await useCountOf(invite)).toBe(0);
    });

    it("stops working when the board is deleted (its invites are deleted with it)", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });

      await request(app).delete(`/api/boards/${board.id}`).set(maya.auth);

      expect(await Invite.countDocuments({ boardId: board.id })).toBe(0);
      const res = await redeem(await newUser(), invite.code);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("INVITE_INVALID");
    });

    it("requires a signed-in user", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });

      expect((await request(app).post(`/api/invites/${invite.code}/join`)).status).toBe(401);
      expect((await request(app).post("/api/join").send({ code: invite.code })).status).toBe(401);
    });
  });

  // --- members -----------------------------------------------------------------------------------

  describe("listing members", () => {
    it("shows names and roles, owner first, to every member - including viewers", async () => {
      const maya = await newUser("Maya");
      const sam = await newUser("Sam");
      const alex = await newUser("Alex");
      const board = await createBoardAs(maya);
      await addMember(board, sam, "editor");
      await addMember(board, alex, "viewer");

      const asViewer = await request(app).get(`/api/boards/${board.id}/members`).set(alex.auth);

      expect(asViewer.status).toBe(200);
      expect(asViewer.body.members).toEqual([
        { userId: maya.id, displayName: "Maya", role: "owner" },
        { userId: sam.id, displayName: "Sam", role: "editor" },
        { userId: alex.id, displayName: "Alex", role: "viewer" },
      ]);
      expect(JSON.stringify(asViewer.body)).not.toMatch(/email|passwordHash/);
    });

    it("answers a stranger with 404", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);
      const res = await request(app)
        .get(`/api/boards/${board.id}/members`)
        .set((await newUser()).auth);
      expect(res.status).toBe(404);
    });
  });

  describe("changing a member's role", () => {
    const changeRole = (owner, board, user, role) =>
      request(app)
        .patch(`/api/boards/${board.id}/members/${user.id}`)
        .set(owner.auth)
        .send({ role });

    it("lets the owner switch someone between editor and viewer, and tells live sessions", async () => {
      const maya = await newUser();
      const sam = await newUser("Sam");
      const board = await createBoardAs(maya);
      await addMember(board, sam, "editor");

      const res = await changeRole(maya, board, sam, "viewer");

      expect(res.status).toBe(200);
      expect(res.body.member).toEqual({ userId: sam.id, displayName: "Sam", role: "viewer" });
      expect((await membershipOf(sam, board)).role).toBe("viewer");
      expect((await openBoard(sam, board)).body.board.role).toBe("viewer");
      expect(realtime.memberRoleChanged).toHaveBeenCalledWith(board.id, sam.id, "viewer");
    });

    it("does nothing (and tells nobody) when the role is already that", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, sam, "viewer");

      expect((await changeRole(maya, board, sam, "viewer")).status).toBe(200);
      expect(realtime.memberRoleChanged).not.toHaveBeenCalled();
    });

    it("can never change the owner, and can never make someone an owner", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, sam, "editor");

      const demoteOwner = await changeRole(maya, board, maya, "viewer");
      const promote = await changeRole(maya, board, sam, "owner");

      expect(demoteOwner.status).toBe(400);
      expect(demoteOwner.body.error.code).toBe("CANNOT_MODIFY_OWNER");
      expect(promote.status).toBe(400);
      expect((await membershipOf(maya, board)).role).toBe("owner");
      expect((await membershipOf(sam, board)).role).toBe("editor");
    });

    it("is for the owner only: editors and viewers get 403, strangers 404", async () => {
      const maya = await newUser();
      const editor = await newUser();
      const viewer = await newUser();
      const stranger = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, editor, "editor");
      await addMember(board, viewer, "viewer");

      expect((await changeRole(editor, board, viewer, "editor")).status).toBe(403);
      expect((await changeRole(viewer, board, editor, "viewer")).status).toBe(403);
      expect((await changeRole(stranger, board, viewer, "editor")).status).toBe(404);
      expect((await membershipOf(viewer, board)).role).toBe("viewer");
    });

    it("answers 404 for someone who is not on this board, or a malformed id", async () => {
      const maya = await newUser();
      const outsider = await newUser();
      const board = await createBoardAs(maya);

      expect((await changeRole(maya, board, outsider, "editor")).status).toBe(404);
      const malformed = await request(app)
        .patch(`/api/boards/${board.id}/members/not-an-id`)
        .set(maya.auth)
        .send({ role: "editor" });
      expect(malformed.status).toBe(404);
    });
  });

  describe("removing a member", () => {
    const removeMember = (owner, board, user) =>
      request(app).delete(`/api/boards/${board.id}/members/${user.id}`).set(owner.auth);

    it("takes their access away immediately, and tells live sessions", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, sam, "editor");

      const res = await removeMember(maya, board, sam);

      expect(res.status).toBe(204);
      expect(await membershipOf(sam, board)).toBeNull();
      expect((await openBoard(sam, board)).status).toBe(404);
      expect(realtime.memberRemoved).toHaveBeenCalledWith(board.id, sam.id);
    });

    it("cannot remove the owner", async () => {
      const maya = await newUser();
      const board = await createBoardAs(maya);

      const res = await removeMember(maya, board, maya);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("CANNOT_MODIFY_OWNER");
      expect(await membershipOf(maya, board)).not.toBeNull();
    });

    it("is for the owner only: editors and viewers get 403, strangers 404", async () => {
      const maya = await newUser();
      const editor = await newUser();
      const viewer = await newUser();
      const stranger = await newUser();
      const board = await createBoardAs(maya);
      await addMember(board, editor, "editor");
      await addMember(board, viewer, "viewer");

      expect((await removeMember(editor, board, viewer)).status).toBe(403);
      expect((await removeMember(viewer, board, editor)).status).toBe(403);
      expect((await removeMember(stranger, board, viewer)).status).toBe(404);
      expect(await Membership.countDocuments({ boardId: board.id })).toBe(3);
    });

    it("answers 404 for someone who is not on this board", async () => {
      const maya = await newUser();
      const outsider = await newUser();
      const board = await createBoardAs(maya);
      expect((await removeMember(maya, board, outsider)).status).toBe(404);
    });

    it("a removed person can come back with a still-valid invite", async () => {
      const maya = await newUser();
      const sam = await newUser();
      const board = await createBoardAs(maya);
      const invite = await createInvite(maya, board, { role: "viewer" });
      await redeem(sam, invite.code);
      await removeMember(maya, board, sam);

      const res = await redeem(sam, invite.code);

      expect(res.status).toBe(200);
      expect((await openBoard(sam, board)).status).toBe(200);
    });
  });
});
