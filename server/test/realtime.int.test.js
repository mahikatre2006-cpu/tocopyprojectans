// Integration tests for live collaboration (M8) with the saving part of M10: a real Socket.IO
// server, real clients and a real MongoDB.
//
// Runs only when MONGODB_TEST_URI is set (server/.env). It empties the users, boards, memberships
// and elements collections before every test, so it REFUSES to run unless the database name
// contains "test".
import http from "node:http";
import mongoose from "mongoose";
import { io as connect } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EVENTS } from "@boardly/shared";
import { createApp } from "../src/app.js";
import { Board, Element, initModels, Membership, User } from "../src/models/index.js";
import { createBoardService } from "../src/services/boardService.js";
import { createElementService } from "../src/services/elementService.js";
import { createSocketServer } from "../src/sockets/index.js";
import { createRealtime } from "../src/sockets/realtime.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { testEnv, testLogger } from "./helpers.js";

const TEST_URI = process.env.MONGODB_TEST_URI;

const noteData = (overrides = {}) => ({
  x: 10,
  y: 20,
  w: 200,
  h: 200,
  text: "hello",
  color: "#A8EFCF",
  fontSize: 18,
  ...overrides,
});
const strokeData = () => ({
  x: 0,
  y: 0,
  points: [0, 0, 10, 10, 20, 5],
  color: "#F1F5F9",
  width: 3,
  opacity: 1,
});
const createNote = (id, z = 1, data = noteData()) => ({
  opId: `op_${id}`,
  kind: "create",
  id,
  type: "note",
  z,
  data,
});
const id = (name) => `${name}`.padEnd(8, "_");

describe.skipIf(!TEST_URI)("live collaboration against MongoDB (integration)", () => {
  const env = testEnv();
  const logger = testLogger(env);
  let server;
  let io;
  let realtime;
  let port;
  let clients = [];
  let counter = 0;

  beforeAll(async () => {
    await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
    if (!/test/i.test(mongoose.connection.name)) {
      const name = mongoose.connection.name;
      await mongoose.disconnect();
      throw new Error(`Refusing to run: database "${name}" does not look like a test database.`);
    }
    await initModels();

    realtime = createRealtime({ logger });
    const elementService = createElementService({ logger });
    const app = createApp({ env, logger, getDbStatus: () => "up", realtime });
    server = http.createServer(app);
    io = createSocketServer(server, { env, logger, realtime, elementService });
    await new Promise((resolve) => server.listen(0, resolve));
    port = server.address().port;
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Board.deleteMany({}),
      Membership.deleteMany({}),
      Element.deleteMany({}),
    ]);
  });

  afterEach(() => {
    clients.forEach((client) => client.close());
    clients = [];
  });

  afterAll(async () => {
    await new Promise((resolve) => io.close(resolve));
    await mongoose.disconnect();
  });

  // --- helpers so each test reads like a story -------------------------------------------------

  async function newUser(name = "User") {
    counter += 1;
    const user = await User.create({
      email: `live${counter}@example.com`,
      passwordHash: "not-a-real-hash",
      displayName: name,
    });
    return { id: String(user._id), token: signAccessToken(user, env) };
  }

  async function newBoard(owner, members = {}) {
    const board = await Board.create({ name: "Live board", ownerId: owner.id });
    await Membership.create({ boardId: board._id, userId: owner.id, role: "owner" });
    for (const [user, role] of Object.entries(members)) {
      await Membership.create({ boardId: board._id, userId: user, role });
    }
    return String(board._id);
  }

  /** A connected client that remembers every event it receives. */
  async function connectAs(user) {
    const client = connect(`http://localhost:${port}`, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: user.token },
    });
    clients.push(client);
    client.events = [];
    client.onAny((event, payload) => client.events.push({ event, payload }));
    await new Promise((resolve, reject) => {
      client.on("connect", resolve);
      client.on("connect_error", reject);
    });
    return client;
  }

  const join = (client, boardId) => client.emitWithAck(EVENTS.BOARD_JOIN, { boardId });
  const submit = (client, boardId, ops, batchId = "batch1") =>
    client.emitWithAck(EVENTS.OPS_SUBMIT, { boardId, batchId, ops });
  const eventsOf = (client, name) =>
    client.events.filter((entry) => entry.event === name).map((entry) => entry.payload);
  const pause = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Wait until `client` has received `count` events with this name. */
  async function waitFor(client, name, count = 1) {
    for (let i = 0; i < 100; i += 1) {
      if (eventsOf(client, name).length >= count) return eventsOf(client, name);
      await pause(20);
    }
    throw new Error(`Timed out waiting for "${name}"`);
  }

  async function twoEditors() {
    const alice = await newUser("Alice");
    const bob = await newUser("Bob");
    const boardId = await newBoard(alice, { [bob.id]: "editor" });
    const a = await connectAs(alice);
    const b = await connectAs(bob);
    await join(a, boardId);
    await join(b, boardId);
    return { alice, bob, boardId, a, b };
  }

  // --- joining ---------------------------------------------------------------------------------

  describe("joining a board", () => {
    it("returns your role, your colour, the elements and who is here", async () => {
      const alice = await newUser("Alice");
      const boardId = await newBoard(alice);
      const a = await connectAs(alice);

      const reply = await join(a, boardId);
      expect(reply.ok).toBe(true);
      expect(reply.role).toBe("owner");
      expect(reply.you).toMatchObject({ userId: alice.id, displayName: "Alice" });
      expect(reply.you.color).toMatch(/^#[0-9A-F]{6}$/i);
      expect(reply.elements).toEqual([]);
      expect(reply.presence).toHaveLength(1);
      expect(typeof reply.serverTime).toBe("number");
    });

    it("refuses someone who is not a member, exactly like a board that does not exist", async () => {
      const alice = await newUser("Alice");
      const stranger = await newUser("Stranger");
      const boardId = await newBoard(alice);
      const s = await connectAs(stranger);

      expect(await join(s, boardId)).toEqual({ ok: false, code: "NOT_FOUND" });
      expect(await join(s, "0".repeat(24))).toEqual({ ok: false, code: "NOT_FOUND" });
      expect(await join(s, "not-an-id")).toEqual({ ok: false, code: "VALIDATION" });
    });

    it("tells the others when someone joins and leaves, but only once per person", async () => {
      const { bob, boardId, a } = await twoEditors();
      const joined = await waitFor(a, EVENTS.PRESENCE_JOIN);
      expect(joined[0]).toMatchObject({ userId: bob.id, displayName: "Bob", role: "editor" });

      // A second tab of the same person: nobody is told "Bob joined" again.
      const bobSecondTab = await connectAs(bob);
      await join(bobSecondTab, boardId);
      await pause();
      expect(eventsOf(a, EVENTS.PRESENCE_JOIN)).toHaveLength(1);

      // Closing one tab is not leaving; closing the last one is.
      bobSecondTab.close();
      await pause();
      expect(eventsOf(a, EVENTS.PRESENCE_LEAVE)).toHaveLength(0);
      clients[1].close();
      const left = await waitFor(a, EVENTS.PRESENCE_LEAVE);
      expect(left[0]).toEqual({ userId: bob.id });
    });

    it("lets a person look at only one board at a time", async () => {
      const alice = await newUser("Alice");
      const first = await newBoard(alice);
      const second = await newBoard(alice);
      const a = await connectAs(alice);
      await join(a, first);
      await join(a, second);

      expect(realtime.registry.has(first, alice.id)).toBe(false);
      expect(realtime.registry.has(second, alice.id)).toBe(true);
    });
  });

  // --- changes ---------------------------------------------------------------------------------

  describe("sending changes (AC-02 and the saving of M10)", () => {
    it("saves a create, acknowledges the sender and shows the other person", async () => {
      const { boardId, alice, a, b } = await twoEditors();

      const reply = await submit(a, boardId, [createNote(id("note1"))]);
      expect(reply.ok).toBe(true);
      expect(reply.batchId).toBe("batch1");
      expect(reply.results).toEqual([{ opId: "op_note1___", status: "ok", rev: 1 }]);

      const [applied] = await waitFor(b, EVENTS.OPS_APPLIED);
      expect(applied.by).toBe(alice.id);
      expect(applied.ops[0]).toMatchObject({
        kind: "create",
        id: "note1___",
        type: "note",
        rev: 1,
      });

      // The sender gets the answer as an event too, but never its own change back.
      expect(eventsOf(a, EVENTS.OPS_ACK)).toHaveLength(1);
      expect(eventsOf(a, EVENTS.OPS_APPLIED)).toHaveLength(0);

      // Saved: the element is in the database and the board counts it.
      const saved = await Element.findOne({ boardId, id: "note1___" }).lean();
      expect(saved.data.text).toBe("hello");
      expect(String(saved.createdBy)).toBe(alice.id);
      expect((await Board.findById(boardId)).elementCount).toBe(1);
    });

    it("restores everything, in drawing order, for someone who opens the board later (AC-05)", async () => {
      const { boardId, a } = await twoEditors();
      await submit(a, boardId, [
        createNote(id("top"), 5),
        { kind: "create", id: id("bottom"), type: "stroke", z: 1, data: strokeData() },
        createNote(id("middle"), 3),
      ]);

      const carol = await newUser("Carol");
      await Membership.create({ boardId, userId: carol.id, role: "viewer" });
      const c = await connectAs(carol);
      const reply = await join(c, boardId);
      expect(reply.elements.map((element) => element.id)).toEqual([
        "bottom__",
        "middle__",
        "top_____",
      ]);
      expect(reply.elements[0]).toMatchObject({ type: "stroke", z: 1, rev: 1 });
    });

    it("treats a repeated create as a harmless retry, but refuses a different element with the same id", async () => {
      const { boardId, a } = await twoEditors();
      await submit(a, boardId, [createNote(id("same"))]);

      const retry = await submit(a, boardId, [createNote(id("same"))], "batch2");
      expect(retry.results[0]).toMatchObject({ status: "ok", rev: 1 });
      expect(await Element.countDocuments({ boardId })).toBe(1);

      const different = await submit(a, boardId, [
        createNote(id("same"), 1, noteData({ text: "x" })),
      ]);
      expect(different.results[0]).toMatchObject({ status: "rejected", reason: "CONFLICT" });
    });

    it("lets one person's retry not be taken over by someone else", async () => {
      const { boardId, a, b } = await twoEditors();
      await submit(a, boardId, [createNote(id("mine"))]);
      const theirs = await submit(b, boardId, [createNote(id("mine"))]);
      expect(theirs.results[0]).toMatchObject({ status: "rejected", reason: "CONFLICT" });
    });

    it("merges an update, bumps the revision and tells the others only what changed", async () => {
      const { boardId, a, b } = await twoEditors();
      await submit(a, boardId, [createNote(id("n1"))]);

      const reply = await submit(
        a,
        boardId,
        [{ opId: "u1", kind: "update", id: id("n1"), patch: { x: 300, color: "#FFE066" } }],
        "batch2",
      );
      expect(reply.results[0]).toEqual({ opId: "u1", status: "ok", rev: 2 });

      const applied = await waitFor(b, EVENTS.OPS_APPLIED, 2);
      expect(applied[1].ops[0]).toEqual({
        kind: "update",
        id: "n1______",
        patch: { x: 300, color: "#FFE066" },
        rev: 2,
      });
      const saved = await Element.findOne({ boardId, id: "n1______" }).lean();
      expect(saved.rev).toBe(2);
      expect(saved.data).toMatchObject({ x: 300, y: 20, color: "#FFE066", text: "hello" });
    });

    it("keeps both changes when two people change different fields of the same element", async () => {
      const { boardId, a, b } = await twoEditors();
      await submit(a, boardId, [createNote(id("shared"))]);

      await Promise.all([
        submit(a, boardId, [{ kind: "update", id: id("shared"), patch: { x: 111 } }], "ba"),
        submit(
          b,
          boardId,
          [{ kind: "update", id: id("shared"), patch: { color: "#F783AC" } }],
          "bb",
        ),
      ]);
      const saved = await Element.findOne({ boardId, id: "shared__" }).lean();
      expect(saved.data).toMatchObject({ x: 111, color: "#F783AC" });
      expect(saved.rev).toBe(3);
    });

    it("applies the later of two changes to the same field, and both people end with that value", async () => {
      const { boardId, a, b } = await twoEditors();
      await submit(a, boardId, [createNote(id("race"))]);

      await submit(a, boardId, [{ kind: "update", id: id("race"), patch: { x: 1 } }], "ba");
      await submit(b, boardId, [{ kind: "update", id: id("race"), patch: { x: 2 } }], "bb");
      const saved = await Element.findOne({ boardId, id: "race____" }).lean();
      expect(saved.data.x).toBe(2);
    });

    it("rejects an update to something that is gone, and a field that does not belong", async () => {
      const { boardId, a } = await twoEditors();
      await submit(a, boardId, [
        { kind: "create", id: id("line"), type: "stroke", z: 1, data: strokeData() },
      ]);

      const reply = await submit(a, boardId, [
        { opId: "gone", kind: "update", id: id("missing"), patch: { x: 1 } },
        { opId: "wrong", kind: "update", id: id("line"), patch: { text: "nope" } },
        { opId: "huge", kind: "update", id: id("line"), patch: { x: 9_999_999 } },
      ]);
      expect(reply.results.map((result) => result.reason)).toEqual([
        "NOT_FOUND",
        "VALIDATION",
        "VALIDATION",
      ]);
    });

    it("deletes, and treats deleting something already gone as success", async () => {
      const { boardId, a, b } = await twoEditors();
      await submit(a, boardId, [createNote(id("bye"))]);
      expect((await Board.findById(boardId)).elementCount).toBe(1);

      const first = await submit(a, boardId, [{ kind: "delete", id: id("bye") }], "d1");
      expect(first.results[0].status).toBe("ok");
      const second = await submit(b, boardId, [{ kind: "delete", id: id("bye") }], "d2");
      expect(second.results[0].status).toBe("ok");

      expect(await Element.countDocuments({ boardId })).toBe(0);
      expect((await Board.findById(boardId)).elementCount).toBe(0);
      // Only the real delete is announced: b hears a's, but a is not told about b's no-op.
      const announced = (client) =>
        eventsOf(client, EVENTS.OPS_APPLIED).filter((entry) => entry.ops[0].kind === "delete");
      expect(announced(b)).toHaveLength(1);
      expect(announced(a)).toHaveLength(0);
    });

    it("lets later ops in a batch use the earlier ones (create, move, then delete)", async () => {
      const { boardId, a } = await twoEditors();
      const reply = await submit(a, boardId, [
        createNote(id("combo")),
        { kind: "update", id: id("combo"), patch: { x: 50 } },
        createNote(id("keep"), 2),
        { kind: "delete", id: id("combo") },
      ]);
      expect(reply.results.map((result) => result.status)).toEqual(["ok", "ok", "ok", "ok"]);
      const left = await Element.find({ boardId }).lean();
      expect(left.map((element) => element.id)).toEqual(["keep____"]);
    });

    it("refuses only the bad ops of a batch and applies the rest", async () => {
      const { boardId, a, b } = await twoEditors();
      const reply = await submit(a, boardId, [
        createNote(id("good1")),
        { opId: "bad", kind: "create", id: id("bad"), type: "note", z: 1, data: { x: 1 } },
        { opId: "alsobad", kind: "explode", id: id("x") },
        createNote(id("good2"), 2),
      ]);
      expect(reply.results.map((result) => result.status)).toEqual([
        "ok",
        "rejected",
        "rejected",
        "ok",
      ]);
      expect(reply.results[1]).toMatchObject({ opId: "bad", reason: "VALIDATION" });
      expect(reply.results[2]).toMatchObject({ opId: "alsobad", reason: "VALIDATION" });

      const [applied] = await waitFor(b, EVENTS.OPS_APPLIED);
      expect(applied.ops).toHaveLength(2);
      expect(await Element.countDocuments({ boardId })).toBe(2);
    });

    it("rejects a note with a colour outside the sticky-note palette", async () => {
      const { boardId, a } = await twoEditors();
      const reply = await submit(a, boardId, [
        createNote(id("pink"), 1, noteData({ color: "#123456" })),
      ]);
      expect(reply.results[0]).toMatchObject({ status: "rejected", reason: "VALIDATION" });
    });

    it("refuses a batch of more than 100 ops", async () => {
      const { boardId, a } = await twoEditors();
      const ops = Array.from({ length: 101 }, (_, i) => createNote(`big${i}`.padEnd(8, "_"), i));
      const reply = await submit(a, boardId, ops);
      expect(reply.results.every((result) => result.reason === "PAYLOAD_TOO_LARGE")).toBe(true);
      expect(await Element.countDocuments({ boardId })).toBe(0);
    });

    it("refuses changes for a board you have not joined", async () => {
      const alice = await newUser("Alice");
      const boardId = await newBoard(alice);
      const a = await connectAs(alice);
      expect(await submit(a, boardId, [createNote(id("early"))])).toEqual({
        ok: false,
        code: "NOT_JOINED",
      });
    });

    it("keeps everything that was acknowledged when a person drops off suddenly (AC-13)", async () => {
      const { boardId, a, b } = await twoEditors();
      await submit(b, boardId, [createNote(id("kept"))]);
      b.close(); // the network is cut

      await waitFor(a, EVENTS.PRESENCE_LEAVE);
      expect(await Element.countDocuments({ boardId })).toBe(1);
    });
  });

  // --- permissions (AC-06, server half) --------------------------------------------------------

  describe("viewers and role changes", () => {
    it("rejects every change from a viewer, even from a hacked client, and changes nothing", async () => {
      const alice = await newUser("Alice");
      const vera = await newUser("Vera");
      const boardId = await newBoard(alice, { [vera.id]: "viewer" });
      const a = await connectAs(alice);
      const v = await connectAs(vera);
      await join(a, boardId);
      await join(v, boardId);
      await submit(a, boardId, [createNote(id("safe"))]);

      const reply = await submit(v, boardId, [
        createNote(id("sneaky")),
        { kind: "update", id: id("safe"), patch: { x: 999 } },
        { kind: "delete", id: id("safe") },
      ]);
      expect(reply.results.map((result) => result.reason)).toEqual([
        "FORBIDDEN",
        "FORBIDDEN",
        "FORBIDDEN",
      ]);

      const saved = await Element.find({ boardId }).lean();
      expect(saved.map((element) => element.id)).toEqual(["safe____"]);
      expect(saved[0].data.x).toBe(10);
      await pause();
      expect(eventsOf(a, EVENTS.OPS_APPLIED)).toHaveLength(0);
      // The viewer is told to refresh what it thinks it knows.
      expect(eventsOf(v, EVENTS.BOARD_RESYNC)).toHaveLength(1);
    });

    it("lets a viewer see other people's changes live", async () => {
      const alice = await newUser("Alice");
      const vera = await newUser("Vera");
      const boardId = await newBoard(alice, { [vera.id]: "viewer" });
      const a = await connectAs(alice);
      const v = await connectAs(vera);
      await join(a, boardId);
      await join(v, boardId);
      await submit(a, boardId, [createNote(id("seen"))]);
      const [applied] = await waitFor(v, EVENTS.OPS_APPLIED);
      expect(applied.ops[0].id).toBe("seen____");
    });

    it("applies a role change at once: a promoted viewer can edit, a demoted editor cannot", async () => {
      const { bob, boardId, a, b } = await twoEditors();

      realtime.memberRoleChanged(boardId, bob.id, "viewer");
      const [changed] = await waitFor(b, EVENTS.MEMBER_ROLE_CHANGED);
      expect(changed).toEqual({ boardId, role: "viewer" });
      expect((await waitFor(a, EVENTS.PRESENCE_ROLE))[0]).toEqual({
        userId: bob.id,
        role: "viewer",
      });
      const denied = await submit(b, boardId, [createNote(id("denied"))]);
      expect(denied.results[0].reason).toBe("FORBIDDEN");

      realtime.memberRoleChanged(boardId, bob.id, "editor");
      const allowed = await submit(b, boardId, [createNote(id("allowed"))], "batch2");
      expect(allowed.results[0].status).toBe("ok");
    });

    it("removes a person from the live board when they are removed or leave", async () => {
      const { bob, boardId, a, b } = await twoEditors();
      realtime.memberRemoved(boardId, bob.id);

      expect((await waitFor(b, EVENTS.MEMBER_REMOVED))[0]).toEqual({ boardId });
      expect((await waitFor(a, EVENTS.PRESENCE_LEAVE))[0]).toEqual({ userId: bob.id });
      expect(await submit(b, boardId, [createNote(id("late"))])).toEqual({
        ok: false,
        code: "NOT_JOINED",
      });
      // ... and they cannot walk back in, because the database no longer lists them.
      await Membership.deleteOne({ boardId, userId: bob.id });
      expect(await join(b, boardId)).toEqual({ ok: false, code: "NOT_FOUND" });
    });

    it("closes the live board for everyone when it is deleted, and deletes its elements", async () => {
      const { boardId, a, b } = await twoEditors();
      await submit(a, boardId, [createNote(id("doomed"))]);

      await createBoardService({ realtime }).deleteBoard(boardId);
      expect(await waitFor(a, EVENTS.BOARD_DELETED)).toEqual([{ boardId }]);
      expect(await waitFor(b, EVENTS.BOARD_DELETED)).toEqual([{ boardId }]);
      expect(await Element.countDocuments({ boardId })).toBe(0);
    });

    it("tells everyone on the board when it is renamed", async () => {
      const { boardId, a, b } = await twoEditors();
      realtime.boardRenamed(boardId, "New name");
      expect(await waitFor(a, EVENTS.BOARD_RENAMED)).toEqual([{ boardId, name: "New name" }]);
      expect(await waitFor(b, EVENTS.BOARD_RENAMED)).toEqual([{ boardId, name: "New name" }]);
    });
  });

  // --- previews --------------------------------------------------------------------------------

  describe("live previews", () => {
    const progress = (boardId, extra = {}) => ({
      boardId,
      id: id("stroke"),
      style: { color: "#F1F5F9", width: 3, opacity: 1 },
      pts: [0, 0, 5, 5],
      seq: 0,
      start: true,
      ...extra,
    });

    it("relays a stroke in progress to the others, with the drawer's id, and never saves it", async () => {
      const { alice, boardId, a, b } = await twoEditors();
      a.emit(EVENTS.STROKE_PROGRESS, progress(boardId));

      const [ghost] = await waitFor(b, EVENTS.STROKE_PROGRESS);
      expect(ghost).toMatchObject({ id: "stroke__", by: alice.id, seq: 0, start: true });
      expect(ghost.pts).toEqual([0, 0, 5, 5]);
      expect(ghost.boardId).toBeUndefined();
      expect(await Element.countDocuments({ boardId })).toBe(0);
      expect(eventsOf(a, EVENTS.STROKE_PROGRESS)).toHaveLength(0);
    });

    it("relays a drag preview, and drops malformed previews quietly", async () => {
      const { boardId, a, b } = await twoEditors();
      a.emit(EVENTS.ELEMENT_PREVIEW, { boardId, id: id("moving"), kind: "patch", patch: { x: 5 } });
      a.emit(EVENTS.ELEMENT_PREVIEW, {
        boardId,
        id: id("moving"),
        kind: "patch",
        patch: { x: "no" },
      });
      a.emit(EVENTS.STROKE_PROGRESS, progress(boardId, { pts: [1, 2, 3] })); // odd number of values
      await pause();
      const previews = eventsOf(b, EVENTS.ELEMENT_PREVIEW);
      expect(previews).toHaveLength(1);
      expect(previews[0].patch).toEqual({ x: 5 });
      expect(eventsOf(b, EVENTS.STROKE_PROGRESS)).toHaveLength(0);
    });

    it("ignores previews from viewers and from people who have not joined the board", async () => {
      const alice = await newUser("Alice");
      const vera = await newUser("Vera");
      const boardId = await newBoard(alice, { [vera.id]: "viewer" });
      const a = await connectAs(alice);
      const v = await connectAs(vera);
      await join(a, boardId);
      await join(v, boardId);

      v.emit(EVENTS.STROKE_PROGRESS, progress(boardId));
      const outsider = await connectAs(await newUser("Outsider"));
      outsider.emit(EVENTS.STROKE_PROGRESS, progress(boardId));
      await pause();
      expect(eventsOf(a, EVENTS.STROKE_PROGRESS)).toHaveLength(0);
    });
  });

  // --- cursors (M9, AC-04) ---------------------------------------------------------------------

  describe("cursors", () => {
    async function threePeople() {
      const alice = await newUser("Alice");
      const bob = await newUser("Bob");
      const vera = await newUser("Vera");
      const boardId = await newBoard(alice, { [bob.id]: "editor", [vera.id]: "viewer" });
      const [a, b, v] = [await connectAs(alice), await connectAs(bob), await connectAs(vera)];
      await join(a, boardId);
      await join(b, boardId);
      await join(v, boardId);
      return { alice, bob, vera, boardId, a, b, v };
    }

    it("shows one person's pointer to the two others, but not back to themselves (AC-04)", async () => {
      const { bob, boardId, a, b, v } = await threePeople();
      b.emit(EVENTS.CURSOR_MOVE, { boardId, x: 120.5, y: -40 });

      expect((await waitFor(a, EVENTS.CURSOR_UPDATE))[0]).toEqual({
        userId: bob.id,
        x: 120.5,
        y: -40,
      });
      expect((await waitFor(v, EVENTS.CURSOR_UPDATE))[0]).toEqual({
        userId: bob.id,
        x: 120.5,
        y: -40,
      });
      await pause();
      expect(eventsOf(b, EVENTS.CURSOR_UPDATE)).toHaveLength(0);
    });

    it("shows a viewer's pointer too, so a facilitator can see who is following", async () => {
      const { vera, boardId, a, v } = await threePeople();
      v.emit(EVENTS.CURSOR_MOVE, { boardId, x: 1, y: 2 });
      expect((await waitFor(a, EVENTS.CURSOR_UPDATE))[0]).toMatchObject({ userId: vera.id });
    });

    it("tells the others when a pointer leaves the board", async () => {
      const { bob, boardId, a, b } = await threePeople();
      b.emit(EVENTS.CURSOR_LEAVE, { boardId });
      expect((await waitFor(a, EVENTS.CURSOR_LEAVE))[0]).toEqual({ userId: bob.id });
    });

    it("shares only the id and the position: no name, colour or e-mail", async () => {
      const { boardId, a, b } = await threePeople();
      b.emit(EVENTS.CURSOR_MOVE, { boardId, x: 1, y: 1 });
      const [update] = await waitFor(a, EVENTS.CURSOR_UPDATE);
      expect(Object.keys(update).sort()).toEqual(["userId", "x", "y"]);

      const presence = eventsOf(a, EVENTS.PRESENCE_JOIN)[0];
      expect(Object.keys(presence).sort()).toEqual(
        ["color", "connections", "displayName", "role", "userId"].sort(),
      );
    });

    it("drops malformed positions and pointers from people who have not joined the board", async () => {
      const { boardId, a, b } = await threePeople();
      b.emit(EVENTS.CURSOR_MOVE, { boardId, x: "left", y: 1 });
      b.emit(EVENTS.CURSOR_MOVE, { boardId, x: 1e9, y: 1 });
      b.emit(EVENTS.CURSOR_MOVE, { boardId: "nope", x: 1, y: 1 });

      const outsider = await connectAs(await newUser("Outsider"));
      outsider.emit(EVENTS.CURSOR_MOVE, { boardId, x: 1, y: 1 });
      outsider.emit(EVENTS.CURSOR_LEAVE, { boardId });
      await pause();
      expect(eventsOf(a, EVENTS.CURSOR_UPDATE)).toHaveLength(0);
      expect(eventsOf(a, EVENTS.CURSOR_LEAVE)).toHaveLength(0);
    });

    it("makes the cursor disappear when the person disconnects (presence:leave)", async () => {
      const { bob, a, b } = await threePeople();
      b.close();
      expect((await waitFor(a, EVENTS.PRESENCE_LEAVE))[0]).toEqual({ userId: bob.id });
    });
  });

  // --- abuse -----------------------------------------------------------------------------------

  describe("abuse control", () => {
    it("disconnects a connection that keeps flooding the server", async () => {
      const { boardId, a } = await twoEditors();
      const junk = Array.from({ length: 100 }, () => ({ kind: "nope" }));
      const closed = new Promise((resolve) => a.on("disconnect", resolve));

      let limited = 0;
      for (let i = 0; i < 14 && a.connected; i += 1) {
        const reply = await submit(a, boardId, junk, `flood${i}`).catch(() => null);
        if (reply?.results?.[0]?.reason === "RATE_LIMITED") limited += 1;
      }
      await closed;
      expect(limited).toBeGreaterThan(0);
      expect(eventsOf(a, EVENTS.ERROR).some((error) => error.code === "RATE_LIMITED")).toBe(true);
    });
  });

  // --- the server's own bookkeeping ------------------------------------------------------------

  it("waits for saves in progress before saying it is idle", async () => {
    const service = createElementService({ logger });
    const alice = await newUser("Alice");
    const boardId = await newBoard(alice);
    const saving = service.applyOps(boardId, alice.id, [createNote(id("slow"))]);
    await service.whenIdle();
    expect(await Element.countDocuments({ boardId })).toBe(1);
    expect((await saving).results[0].status).toBe("ok");
  });
});
