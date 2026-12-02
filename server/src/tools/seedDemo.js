import bcrypt from "bcryptjs";
import { ELEMENT_DATA_SCHEMAS, NOTE_COLORS } from "@boardly/shared";
import { Board, Element, Invite, Membership, RefreshToken, User } from "../models/index.js";
import { generateInviteCode } from "../utils/inviteCode.js";

// Demo data for repeatable demos (PRD M16, S16.5): three people and one board that is already
// filled, so a demo does not start with an empty white page. Running it again puts everything back
// exactly as it was; it only ever touches these three accounts and their board.

export const DEMO_PASSWORD = "Demo-board-123";
export const DEMO_BOARD_NAME = "Product launch planning";
export const DEMO_PEOPLE = [
  { key: "alice", email: "demo.alice@example.test", displayName: "Alice Demo", role: "owner" },
  { key: "bob", email: "demo.bob@example.test", displayName: "Bob Demo", role: "editor" },
  { key: "cara", email: "demo.cara@example.test", displayName: "Cara Demo", role: "viewer" },
];

const [MINT, PEACH, SKY, YELLOW, PINK, VIOLET] = NOTE_COLORS;

/** What is drawn on the demo board: [who, type, data]. Positions are in board units. */
function demoElements() {
  const note = (who, x, y, text, color) => [
    who,
    "note",
    { x, y, w: 220, h: 180, text, color, fontSize: 18 },
  ];
  const frame = (x, y, w, h, stroke) => [
    "alice",
    "shape",
    { kind: "rect", x, y, w, h, stroke, strokeWidth: 2, fill: null },
  ];
  return [
    [
      "alice",
      "text",
      { x: 60, y: 20, text: "Product launch planning", fontSize: 40, color: "#F1F5F9" },
    ],
    // three columns
    frame(40, 100, 280, 520, "#38D9A9"),
    frame(360, 100, 280, 520, "#FFA94D"),
    frame(680, 100, 280, 520, "#4DABF7"),
    ["alice", "text", { x: 60, y: 112, text: "Ideas", fontSize: 24, color: "#38D9A9" }],
    ["alice", "text", { x: 380, y: 112, text: "Risks", fontSize: 24, color: "#FFA94D" }],
    ["alice", "text", { x: 700, y: 112, text: "Next steps", fontSize: 24, color: "#4DABF7" }],
    note("alice", 70, 160, "Live demo at the launch event", MINT),
    note("bob", 70, 360, "Short video of the board in action", MINT),
    note("alice", 390, 160, "Atlas free tier may pause: resume it before the demo", PEACH),
    note("bob", 390, 360, "Slow venue Wi-Fi: test the reconnect", PEACH),
    note("alice", 710, 160, "Book the demo room", YELLOW),
    note("bob", 710, 360, "Invite the pilot teams", SKY),
    // an arrow from the ideas to the next steps, and a few hand-drawn marks
    [
      "alice",
      "shape",
      {
        kind: "arrow",
        x: 330,
        y: 650,
        w: 0,
        h: 0,
        x2: 360,
        y2: 0,
        stroke: "#F783AC",
        strokeWidth: 4,
        fill: null,
      },
    ],
    [
      "alice",
      "shape",
      {
        kind: "ellipse",
        x: 780,
        y: 650,
        w: 160,
        h: 70,
        stroke: "#B197FC",
        strokeWidth: 3,
        fill: null,
      },
    ],
    ["alice", "text", { x: 805, y: 670, text: "Launch!", fontSize: 24, color: "#B197FC" }],
    [
      "bob",
      "stroke",
      {
        x: 60,
        y: 660,
        points: [0, 0, 40, -18, 80, 8, 120, -18, 160, 8, 200, -10],
        color: "#FFE066",
        width: 4,
        opacity: 1,
      },
    ],
    [
      "cara",
      "note",
      {
        x: 1010,
        y: 160,
        w: 220,
        h: 180,
        text: "Cara can only watch: she is a viewer",
        color: VIOLET,
        fontSize: 18,
      },
    ],
    [
      "alice",
      "note",
      {
        x: 1010,
        y: 380,
        w: 220,
        h: 180,
        text: "Try drawing with two windows open",
        color: PINK,
        fontSize: 18,
      },
    ],
  ];
}

/** Remove what an earlier run created (and nothing else). */
async function removeDemo() {
  const users = await User.find({ email: { $in: DEMO_PEOPLE.map((p) => p.email) } }, "_id").lean();
  const userIds = users.map((u) => u._id);
  const boards = await Board.find({ ownerId: { $in: userIds } }, "_id").lean();
  const boardIds = boards.map((b) => b._id);
  await Promise.all([
    Element.deleteMany({ boardId: { $in: boardIds } }),
    Invite.deleteMany({ boardId: { $in: boardIds } }),
    Membership.deleteMany({ $or: [{ boardId: { $in: boardIds } }, { userId: { $in: userIds } }] }),
    RefreshToken.deleteMany({ userId: { $in: userIds } }),
  ]);
  await Board.deleteMany({ _id: { $in: boardIds } });
  await User.deleteMany({ _id: { $in: userIds } });
}

/**
 * Create the demo people and board. Needs an open database connection.
 * Returns { password, people, board: { id, name }, invites: { editor, viewer }, elements }.
 */
export async function seedDemo({ bcryptCost = 10 } = {}) {
  await removeDemo();

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, bcryptCost);
  const users = {};
  for (const person of DEMO_PEOPLE) {
    users[person.key] = await User.create({
      email: person.email,
      displayName: person.displayName,
      passwordHash,
    });
  }

  const board = await Board.create({ name: DEMO_BOARD_NAME, ownerId: users.alice._id });
  await Membership.insertMany(
    DEMO_PEOPLE.map((person) => ({
      boardId: board._id,
      userId: users[person.key]._id,
      role: person.role,
    })),
  );
  const invites = {};
  for (const role of ["editor", "viewer"]) {
    const invite = await Invite.create({
      boardId: board._id,
      code: generateInviteCode(),
      role,
      createdBy: users.alice._id,
    });
    invites[role] = invite.code;
  }

  const docs = demoElements().map(([who, type, data], i) => ({
    boardId: board._id,
    id: `demo_${String(i + 1).padStart(3, "0")}_${type}`,
    type,
    z: i + 1,
    createdBy: users[who]._id,
    data: ELEMENT_DATA_SCHEMAS[type].parse(data), // the same rules the server applies to real changes
  }));
  await Element.insertMany(docs);
  await Board.updateOne({ _id: board._id }, { $set: { elementCount: docs.length } });

  return {
    password: DEMO_PASSWORD,
    people: DEMO_PEOPLE,
    board: { id: String(board._id), name: DEMO_BOARD_NAME },
    invites,
    elements: docs.length,
  };
}
