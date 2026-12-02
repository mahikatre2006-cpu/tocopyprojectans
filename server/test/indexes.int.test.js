// M14-08 / NFR-02: the queries the app runs all the time must use an index, never read a whole
// collection. Each query is run with MongoDB's explain() against a database with enough rows that
// a missing index would show, and the plan must contain IXSCAN (or an id lookup) and no COLLSCAN.
//
// Runs only when MONGODB_TEST_URI is set (server/.env); it refuses a database not named "test".
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Board,
  Element,
  initModels,
  Invite,
  Membership,
  RefreshToken,
  User,
} from "../src/models/index.js";

const TEST_URI = process.env.MONGODB_TEST_URI;

describe.skipIf(!TEST_URI)("indexes (M14-08)", () => {
  let user;
  let board;
  let invite;
  let token;

  beforeAll(async () => {
    await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
    if (!/test/i.test(mongoose.connection.name)) {
      await mongoose.disconnect();
      throw new Error("Refusing to run: this does not look like a test database.");
    }
    await initModels();
    await Promise.all([
      User.deleteMany({}),
      Board.deleteMany({}),
      Membership.deleteMany({}),
      Element.deleteMany({}),
      Invite.deleteMany({}),
      RefreshToken.deleteMany({}),
    ]);

    // 200 people, 200 boards, 400 memberships, 6 000 elements: enough for a scan to be visible.
    const users = await User.insertMany(
      Array.from({ length: 200 }, (_, i) => ({
        email: `idx${i}@example.com`,
        passwordHash: "x",
        displayName: `Person ${i}`,
      })),
    );
    const boards = await Board.insertMany(
      users.map((u, i) => ({ name: `Board ${i}`, ownerId: u._id })),
    );
    await Membership.insertMany([
      ...boards.map((b, i) => ({ boardId: b._id, userId: users[i]._id, role: "owner" })),
      ...boards.map((b, i) => ({
        boardId: b._id,
        userId: users[(i + 1) % users.length]._id,
        role: "editor",
      })),
    ]);
    await Element.insertMany(
      Array.from({ length: 6_000 }, (_, i) => ({
        boardId: boards[i % 5]._id,
        id: `el${String(i).padStart(6, "0")}`.padEnd(21, "_"),
        type: "note",
        z: i,
        createdBy: users[0]._id,
        data: { x: i, y: i },
      })),
    );
    user = users[0];
    board = boards[0];
    invite = await Invite.create({
      boardId: board._id,
      code: "K7Q2M9XPA4",
      role: "editor",
      createdBy: user._id,
    });
    token = await RefreshToken.create({
      userId: user._id,
      tokenHash: "h".repeat(64),
      family: "f1",
      expiresAt: new Date(Date.now() + 3_600_000),
    });
  }, 120_000);

  afterAll(async () => {
    await Promise.all([
      User.deleteMany({}),
      Board.deleteMany({}),
      Membership.deleteMany({}),
      Element.deleteMany({}),
      Invite.deleteMany({}),
      RefreshToken.deleteMany({}),
    ]);
    await mongoose.disconnect();
  });

  /** The plan, as text, so we can look for stage names anywhere in it. */
  const planOf = async (query) => JSON.stringify(await query.explain("queryPlanner"));

  // (Counting a board's elements uses the same { boardId } filter as opening it, so it is covered.)
  // The five hottest queries first (every request, every board open, every saved change), then the rest.
  const QUERIES = {
    "who is this user on this board (every request and every board:join)": () =>
      Membership.findOne({ boardId: board._id, userId: user._id }),
    "all elements of a board, for opening it": () =>
      Element.find({ boardId: board._id }).sort({ id: 1 }),
    "the elements a batch of changes talks about": () =>
      Element.find({ boardId: board._id, id: { $in: ["el000000".padEnd(21, "_")] } }),
    "the dashboard list: my memberships": () =>
      Membership.aggregate([
        { $match: { userId: user._id } },
        { $sort: { lastOpenedAt: -1, _id: -1 } },
        { $limit: 21 },
      ]),
    "log in: find the user by e-mail": () => User.findOne({ email: "idx1@example.com" }),
    "renew a login: find the refresh token by its hash": () =>
      RefreshToken.findOne({ tokenHash: token.tokenHash }),
    "redeem an invite: find it by code": () => Invite.findOne({ code: invite.code }),
    "members of a board": () => Membership.find({ boardId: board._id }).sort({ createdAt: 1 }),
    "invites of a board": () => Invite.find({ boardId: board._id }).sort({ createdAt: -1 }),
    "end a whole login family": () => RefreshToken.find({ family: "f1" }),
    "boards a user owns": () => Board.find({ ownerId: user._id }),
  };

  for (const [name, makeQuery] of Object.entries(QUERIES)) {
    it(`${name} uses an index`, async () => {
      const query = makeQuery();
      const plan = await planOf(query);
      expect(plan).not.toContain("COLLSCAN");
      expect(plan).toMatch(/IXSCAN|IDHACK|EXPRESS/);
    });
  }

  it("the dashboard list reads only the user's own memberships, not every membership", async () => {
    const stats = await Membership.aggregate([
      { $match: { userId: user._id } },
      { $sort: { lastOpenedAt: -1, _id: -1 } },
      { $limit: 21 },
    ]).explain("executionStats");
    const text = JSON.stringify(stats);
    const examined = [...text.matchAll(/"totalDocsExamined":(\d+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...examined)).toBeLessThanOrEqual(5); // this user has 2 memberships out of 400
  });
});
