// The demo seed (M16, S16.5) against the Atlas test database: it must make a valid, complete demo,
// be safe to run twice, and never touch anybody else's data.
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ELEMENT_DATA_SCHEMAS } from "@boardly/shared";
import {
  Board,
  Element,
  initModels,
  Invite,
  Membership,
  RefreshToken,
  User,
} from "../src/models/index.js";
import { DEMO_BOARD_NAME, DEMO_PASSWORD, DEMO_PEOPLE, seedDemo } from "../src/tools/seedDemo.js";
import bcrypt from "bcryptjs";

const TEST_URI = process.env.MONGODB_TEST_URI;

describe.skipIf(!TEST_URI)("demo seed (M16)", () => {
  let bystander;

  beforeAll(async () => {
    await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
    if (!/test/i.test(mongoose.connection.name)) {
      await mongoose.disconnect();
      throw new Error("Refusing to run: this does not look like a test database.");
    }
    await initModels();
    await Promise.all(
      [User, Board, Membership, Element, Invite, RefreshToken].map((model) => model.deleteMany({})),
    );
    bystander = await User.create({
      email: "bystander@example.com",
      passwordHash: "x",
      displayName: "Bystander",
    });
  }, 60_000);

  afterAll(async () => {
    await Promise.all(
      [User, Board, Membership, Element, Invite, RefreshToken].map((model) => model.deleteMany({})),
    );
    await mongoose.disconnect();
  });

  it("creates the three demo people, one board, the right roles and two invites", async () => {
    const result = await seedDemo({ bcryptCost: 4 });

    const users = await User.find({ email: { $in: DEMO_PEOPLE.map((p) => p.email) } }).select(
      "+passwordHash",
    );
    expect(users).toHaveLength(3);
    for (const user of users) {
      expect(await bcrypt.compare(DEMO_PASSWORD, user.passwordHash)).toBe(true);
    }

    const board = await Board.findById(result.board.id);
    expect(board.name).toBe(DEMO_BOARD_NAME);
    const memberships = await Membership.find({ boardId: board._id }).populate("userId", "email");
    expect(Object.fromEntries(memberships.map((m) => [m.userId.email, m.role]))).toEqual({
      "demo.alice@example.test": "owner",
      "demo.bob@example.test": "editor",
      "demo.cara@example.test": "viewer",
    });

    const invites = await Invite.find({ boardId: board._id });
    expect(invites.map((i) => i.role).sort()).toEqual(["editor", "viewer"]);
    expect(invites.every((i) => i.expiresAt === null && i.maxUses === null)).toBe(true);
  });

  it("fills the board with valid elements, and the stored count is right", async () => {
    const result = await seedDemo({ bcryptCost: 4 });
    const elements = await Element.find({ boardId: result.board.id }).lean();

    expect(elements).toHaveLength(result.elements);
    expect(elements.length).toBeGreaterThan(10);
    expect(new Set(elements.map((e) => e.id)).size).toBe(elements.length);
    expect(new Set(elements.map((e) => e.type))).toEqual(
      new Set(["text", "shape", "note", "stroke"]),
    );
    for (const element of elements) {
      expect(ELEMENT_DATA_SCHEMAS[element.type].safeParse(element.data).success, element.id).toBe(
        true,
      );
    }
    expect((await Board.findById(result.board.id)).elementCount).toBe(elements.length);
  });

  it("can run again: everything is reset, nothing is doubled, and other people are untouched", async () => {
    await seedDemo({ bcryptCost: 4 });
    const second = await seedDemo({ bcryptCost: 4 });

    expect(await User.countDocuments({ email: /^demo\..*@example\.test$/ })).toBe(3);
    expect(await Board.countDocuments({ name: DEMO_BOARD_NAME })).toBe(1);
    expect(await Element.countDocuments({})).toBe(second.elements);
    expect(await Invite.countDocuments({})).toBe(2);
    expect(await Membership.countDocuments({})).toBe(3);
    expect(await User.findById(bystander._id)).not.toBeNull();
  });
});
