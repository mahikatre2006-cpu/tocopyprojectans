// M14-02: a hostile client on the live connection. Every kind of bad input is sent and the test
// checks two things each time: the bad input changed nothing, and the server still works
// afterwards (a normal person can still join, draw and be heard).
//
// Runs only when MONGODB_TEST_URI is set (server/.env); it refuses a database not named "test".
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EVENTS, MAX_POINTS_PER_STROKE } from "@boardly/shared";
import { Element } from "../src/models/index.js";
import { signAccessToken } from "../src/utils/tokens.js";
import {
  TEST_URI,
  createNote,
  eventsOf,
  id,
  join,
  pause,
  startKit,
  strokeData,
  submit,
  waitFor,
} from "./liveKit.js";

describe.skipIf(!TEST_URI)("hostile socket clients (M14-02)", () => {
  let kit;
  beforeAll(async () => {
    kit = await startKit();
  });
  afterAll(() => kit.stop());
  beforeEach(async () => {
    kit.closeClients();
    await kit.reset();
  });

  /** An owner and an editor on one board, both connected and joined. */
  async function room() {
    const owner = await kit.newUser("Owner");
    const editor = await kit.newUser("Editor");
    const stranger = await kit.newUser("Stranger");
    const boardId = await kit.newBoard(owner, { [editor.id]: "editor" });
    const o = await kit.connectAs(owner);
    const e = await kit.connectAs(editor);
    await join(o, boardId);
    await join(e, boardId);
    return { owner, editor, stranger, boardId, o, e };
  }

  /** The server is still healthy: a fresh note from a normal person is saved and heard. */
  async function expectHealthy({ boardId, o, e }, name) {
    const reply = await submit(o, boardId, [createNote(id(name))], `ok_${name}`);
    expect(reply.results[0].status).toBe("ok");
    const heard = await waitFor(e, EVENTS.OPS_APPLIED, 1);
    expect(heard.length).toBeGreaterThan(0);
  }

  const GARBAGE = [
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
    ["a string", "hello"],
    ["an array", []],
    ["a huge string", "x".repeat(200_000)],
    ["an empty object", {}],
    ["a prototype-pollution object", JSON.parse('{"__proto__":{"isAdmin":true},"boardId":"x"}')],
    ["an operator object", { boardId: { $ne: null } }],
    ["a nested operator object", { boardId: "a".repeat(24), batchId: "b", ops: { $gt: "" } }],
  ];

  const ACKED = [EVENTS.BOARD_JOIN, EVENTS.OPS_SUBMIT, EVENTS.BOARD_LEAVE];

  describe("garbage in every event", () => {
    for (const event of [
      EVENTS.BOARD_JOIN,
      EVENTS.OPS_SUBMIT,
      EVENTS.STROKE_PROGRESS,
      EVENTS.ELEMENT_PREVIEW,
      EVENTS.CURSOR_MOVE,
      EVENTS.CURSOR_LEAVE,
      EVENTS.BOARD_LEAVE,
    ]) {
      it(`${event}: survives every kind of garbage and still serves the others`, async () => {
        const ctx = await room();
        for (const [, payload] of GARBAGE) {
          // Sent with an acknowledgement callback (where the event has one) and without.
          if (ACKED.includes(event)) await ctx.e.timeout(2000).emitWithAck(event, payload);
          ctx.e.emit(event, payload);
        }
        await pause(150);
        await join(ctx.e, ctx.boardId); // board:leave really does leave; come back for the check
        expect(await Element.countDocuments({ boardId: ctx.boardId })).toBe(0);
        await expectHealthy(ctx, "after_" + event.replace(/\W/g, "").slice(0, 5));
      });
    }
  });

  describe("bad changes inside a well-formed batch", () => {
    const create = (name, type, data, z = 1) => ({
      opId: `op_${name}`,
      kind: "create",
      id: id(name),
      type,
      z,
      data,
    });

    it("rejects them one by one and saves nothing", async () => {
      const ctx = await room();
      const note = createNote(id("n")).data;
      const bad = [
        create("unknown", "script", { x: 0, y: 0 }),
        create("nan", "note", { ...note, x: Number.NaN }),
        create("inf", "note", { ...note, y: Number.POSITIVE_INFINITY }),
        create("colour", "note", { ...note, color: "red; background:url(x)" }),
        create("longtext", "note", { ...note, text: "x".repeat(100_000) }),
        create("bigstroke", "stroke", {
          ...strokeData(),
          points: Array.from({ length: 2 * (MAX_POINTS_PER_STROKE + 1) }, (_, i) => i % 100),
        }),
        create("oddstroke", "stroke", { ...strokeData(), points: [1, 2, 3] }),
        { opId: "op_noid", kind: "create", type: "note", z: 1, data: note },
        { opId: "op_kind", kind: "drop-database", id: id("k"), data: {} },
      ];
      const reply = await submit(ctx.e, ctx.boardId, bad);
      expect(reply.ok).toBe(true);
      expect(reply.results.every((result) => result.status === "rejected")).toBe(true);
      expect(await Element.countDocuments({ boardId: ctx.boardId })).toBe(0);
      await expectHealthy(ctx, "after_bad");
    });

    it("keeps operator-looking keys out of the database (they are stripped, not stored)", async () => {
      const ctx = await room();
      const note = createNote(id("n")).data;
      const reply = await submit(ctx.e, ctx.boardId, [
        createNote(id("extra"), 1, {
          ...note,
          $where: "sleep(1000)",
          "a.b": 1,
          __proto__: { x: 1 },
        }),
      ]);
      expect(reply.results[0].status).toBe("ok");
      const stored = await Element.findOne({ boardId: ctx.boardId }).lean();
      expect(Object.keys(stored.data).sort()).toEqual(Object.keys(note).sort());
    });

    it("cannot change or delete an element on another board by guessing its id", async () => {
      const ctx = await room();
      const victimOwner = await kit.newUser("Victim");
      const victimBoard = await kit.newBoard(victimOwner);
      const v = await kit.connectAs(victimOwner);
      await join(v, victimBoard);
      await submit(v, victimBoard, [createNote(id("secret"))]);

      const reply = await submit(ctx.e, ctx.boardId, [
        { opId: "op_u", kind: "update", id: id("secret"), patch: { text: "hacked" } },
        { opId: "op_d", kind: "delete", id: id("secret") },
      ]);
      expect(reply.ok).toBe(true); // whatever it answers, the other board must be untouched
      const stored = await Element.findOne({ boardId: victimBoard, id: id("secret") }).lean();
      expect(stored?.data?.text).toBe("hello");
    });

    it("cannot name a board it has not joined inside a batch for one it has", async () => {
      const ctx = await room();
      const other = await kit.newBoard(await kit.newUser("Other"));
      expect(await submit(ctx.e, other, [createNote(id("wrongroom"))])).toEqual({
        ok: false,
        code: "NOT_JOINED",
      });
      expect(await Element.countDocuments({ boardId: other })).toBe(0);
    });
  });

  describe("people who should not be there", () => {
    it("a non-member cannot join, draw, preview or move a cursor", async () => {
      const ctx = await room();
      const s = await kit.connectAs(ctx.stranger);
      expect(await join(s, ctx.boardId)).toEqual({ ok: false, code: "NOT_FOUND" });
      expect(await submit(s, ctx.boardId, [createNote(id("sneak"))])).toEqual({
        ok: false,
        code: "NOT_JOINED",
      });
      s.emit(EVENTS.CURSOR_MOVE, { boardId: ctx.boardId, x: 1, y: 1 });
      s.emit(EVENTS.STROKE_PROGRESS, { boardId: ctx.boardId, id: id("s"), points: [0, 0] });
      await pause(200);
      expect(eventsOf(ctx.o, EVENTS.CURSOR_UPDATE)).toHaveLength(0);
      expect(eventsOf(ctx.o, EVENTS.STROKE_PROGRESS)).toHaveLength(0);
      expect(await Element.countDocuments({ boardId: ctx.boardId })).toBe(0);
    });

    it("someone removed from the board cannot keep drawing on the open connection", async () => {
      const ctx = await room();
      kit.realtime.memberRemoved(ctx.boardId, ctx.editor.id);
      await waitFor(ctx.e, EVENTS.MEMBER_REMOVED);
      const reply = await submit(ctx.e, ctx.boardId, [createNote(id("after_rm"))]);
      expect(reply).toEqual({ ok: false, code: "NOT_JOINED" });
      expect(await Element.countDocuments({ boardId: ctx.boardId })).toBe(0);
    });

    it("an editor demoted to viewer is refused at once, with no reload", async () => {
      const ctx = await room();
      kit.realtime.memberRoleChanged(ctx.boardId, ctx.editor.id, "viewer");
      const reply = await submit(ctx.e, ctx.boardId, [createNote(id("after_dn"))]);
      expect(reply.results[0]).toMatchObject({ status: "rejected", reason: "FORBIDDEN" });
      expect(await Element.countDocuments({ boardId: ctx.boardId })).toBe(0);
    });

    it("a token for a user that was never created is refused on a board", async () => {
      const ctx = await room();
      const ghost = {
        id: "665f1c2e9b1d8a00cccccccc",
        token: signAccessToken({ _id: "665f1c2e9b1d8a00cccccccc", displayName: "Ghost" }, kit.env),
      };
      const g = await kit.connectAs(ghost);
      expect(await join(g, ctx.boardId)).toEqual({ ok: false, code: "NOT_FOUND" });
    });
  });

  describe("flooding", () => {
    it("a flood of cursor and preview messages is dropped and the room stays usable", async () => {
      const ctx = await room();
      for (let i = 0; i < 2_000; i += 1) {
        ctx.e.volatile.emit(EVENTS.CURSOR_MOVE, { boardId: ctx.boardId, x: i, y: i });
      }
      await pause(500);
      const heard = eventsOf(ctx.o, EVENTS.CURSOR_UPDATE).length;
      expect(heard).toBeLessThan(2_000); // the token bucket dropped most of them
      await expectHealthy(ctx, "after_flood");
    });

    it("many joins and leaves in a row leave no ghost in the room", async () => {
      const ctx = await room();
      for (let i = 0; i < 30; i += 1) {
        await join(ctx.e, ctx.boardId);
        ctx.e.emit(EVENTS.BOARD_LEAVE);
      }
      await join(ctx.e, ctx.boardId);
      const reply = await join(ctx.o, ctx.boardId);
      expect(reply.presence.filter((person) => person.userId === ctx.editor.id)).toHaveLength(1);
    });
  });
});
