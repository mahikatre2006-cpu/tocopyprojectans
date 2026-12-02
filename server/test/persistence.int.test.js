// Integration tests for saving and recovery (M10): a real Socket.IO server and a real MongoDB.
//
// Runs only when MONGODB_TEST_URI is set (server/.env). It empties the users, boards, memberships
// and elements collections before every test, so it REFUSES to run unless the database name
// contains "test".
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EVENTS, MAX_ELEMENTS_PER_BOARD } from "@boardly/shared";
import { Board, Element, Membership } from "../src/models/index.js";
import { createElementService } from "../src/services/elementService.js";
import { diffSnapshots, verifyBoard } from "../src/tools/verifyBoard.js";
import { toWireElement } from "../src/models/Element.js";
import {
  TEST_URI,
  createNote,
  eventsOf,
  id,
  join,
  noteData,
  pause,
  startKit,
  strokeData,
  submit,
  waitFor,
} from "./liveKit.js";

describe.skipIf(!TEST_URI)("saving and recovery against MongoDB (integration)", () => {
  let kit;
  const slowRead = { ms: 0 }; // when set, loading a board for a joiner is made slow

  beforeAll(async () => {
    kit = await startKit({
      snapshotLimits: { threshold: 6, chunkSize: 3 }, // "big" boards are small enough to test
      wrapService: (service) => ({
        ...service,
        loadSnapshot: async (boardId) => {
          if (slowRead.ms) await pause(slowRead.ms);
          return service.loadSnapshot(boardId);
        },
      }),
    });
  });
  beforeEach(() => kit.reset());
  afterEach(() => {
    vi.restoreAllMocks();
    slowRead.ms = 0;
    kit.closeClients();
  });
  afterAll(() => kit.stop());

  /** Alice (owner) and Bob (editor) both on a fresh board, joined. */
  async function twoEditors() {
    const alice = await kit.newUser("Alice");
    const bob = await kit.newUser("Bob");
    const boardId = await kit.newBoard(alice, { [bob.id]: "editor" });
    const a = await kit.connectAs(alice);
    const b = await kit.connectAs(bob);
    await join(a, boardId);
    await join(b, boardId);
    return { alice, bob, boardId, a, b };
  }

  const countOnBoard = async (boardId) => (await Board.findById(boardId)).elementCount;
  const storedCount = (boardId) => Element.countDocuments({ boardId });

  // --- resuming (AC-05) ------------------------------------------------------------------------

  describe("resuming a board (AC-05)", () => {
    it("shows a new device exactly what was saved: every type, field, revision and the drawing order", async () => {
      const { boardId, a } = await twoEditors();
      const shape = {
        kind: "rect",
        x: 5,
        y: 6,
        w: 100,
        h: 60,
        x2: 0,
        y2: 0,
        stroke: "#13A8FF",
        strokeWidth: 4,
        fill: "#FFE066",
      };
      const text = { x: 7, y: 8, text: "Hello", fontSize: 24, color: "#F1F5F9", w: null };
      await submit(a, boardId, [
        createNote(id("note"), 4),
        { kind: "create", id: id("stroke"), type: "stroke", z: 1, data: strokeData() },
        { kind: "create", id: id("shape"), type: "shape", z: 3, data: shape },
        { kind: "create", id: id("text"), type: "text", z: 2, data: text },
        createNote(id("gone"), 9),
      ]);
      await submit(
        a,
        boardId,
        [
          { kind: "update", id: id("note"), patch: { x: 300, color: "#F783AC", text: "moved" } },
          { kind: "update", id: id("stroke"), patch: { z: 10 } }, // brought to the front
          { kind: "update", id: id("shape"), patch: { fill: null, w: 150 } },
          { kind: "delete", id: id("gone") },
        ],
        "batch2",
      );
      a.close(); // closes the browser

      const carol = await kit.newUser("Carol");
      const stored = (await Element.find({ boardId }).sort({ z: 1, id: 1 }).lean()).map(
        toWireElement,
      );
      const device = await kit.connectAs(carol);
      await Membership.create({ boardId, userId: carol.id, role: "viewer" });
      const reply = await join(device, boardId);

      expect(reply.elements.map((element) => element.id)).toEqual([
        id("text"),
        id("shape"),
        id("note"),
        id("stroke"),
      ]); // z: 2, 3, 4, 10
      expect(reply.elements.find((e) => e.id === id("note"))).toMatchObject({
        rev: 2,
        data: { x: 300, color: "#F783AC", text: "moved", y: 20, w: 200 },
      });
      expect(reply.elements.find((e) => e.id === id("shape")).data).toMatchObject({
        fill: null,
        w: 150,
        stroke: "#13A8FF",
      });
      expect(reply.elements.find((e) => e.id === id("stroke")).z).toBe(10);
      // ... and the checker agrees that nothing differs from the database.
      expect(diffSnapshots(reply.elements, stored).ok).toBe(true);
    });

    it("keeps a person's acknowledged work when their connection is cut (AC-13)", async () => {
      const { boardId, a, b } = await twoEditors();
      await submit(b, boardId, [createNote(id("kept"))]);
      b.close();
      await waitFor(a, EVENTS.PRESENCE_LEAVE);
      expect(await storedCount(boardId)).toBe(1);
      expect(eventsOf(a, EVENTS.OPS_APPLIED)[0].ops[0].id).toBe(id("kept"));
    });
  });

  // --- when saving goes wrong ------------------------------------------------------------------

  describe("when saving goes wrong (PRD M10 edge cases)", () => {
    const blip = new Error("connection reset");

    it("retries once after a hiccup, and the sender never notices", async () => {
      const { boardId, a, b } = await twoEditors();
      vi.spyOn(Element, "bulkWrite").mockRejectedValueOnce(blip);

      const reply = await submit(a, boardId, [createNote(id("retry"))]);
      expect(reply.results[0]).toMatchObject({ status: "ok", rev: 1 });
      expect(await storedCount(boardId)).toBe(1);
      expect(await countOnBoard(boardId)).toBe(1);
      await pause();
      expect(eventsOf(b, EVENTS.BOARD_RESYNC)).toHaveLength(0);
    });

    it("refuses with PERSIST_FAILED when the retry fails too, tells the room to resync, and accepts the same change later", async () => {
      const { boardId, a, b } = await twoEditors();
      const spy = vi.spyOn(Element, "bulkWrite").mockRejectedValue(blip);

      const reply = await submit(a, boardId, [createNote(id("later"))]);
      expect(reply.results[0]).toMatchObject({ status: "rejected", reason: "PERSIST_FAILED" });
      expect(reply.results[0].rev).toBeUndefined();
      // The others were told before the write, so they are now told to forget it.
      expect(eventsOf(b, EVENTS.OPS_APPLIED)).toHaveLength(1);
      await waitFor(b, EVENTS.BOARD_RESYNC);
      expect(await storedCount(boardId)).toBe(0);
      expect(await countOnBoard(boardId)).toBe(0);

      spy.mockRestore();
      const again = await submit(a, boardId, [createNote(id("later"))], "batch2");
      expect(again.results[0]).toMatchObject({ status: "ok", rev: 1 });
      expect(await storedCount(boardId)).toBe(1);
    });

    it("copes when the write DID land but the answer was lost, even twice", async () => {
      const { boardId, a } = await twoEditors();
      const real = Element.bulkWrite.bind(Element);
      vi.spyOn(Element, "bulkWrite").mockImplementation(async (...args) => {
        await real(...args);
        throw new Error("answer lost");
      });

      const reply = await submit(a, boardId, [createNote(id("landed"))]);
      expect(reply.results[0].reason).toBe("PERSIST_FAILED");
      // The element is stored once (the retry did not duplicate it) and the count was put right.
      expect(await storedCount(boardId)).toBe(1);
      expect(await countOnBoard(boardId)).toBe(1);

      // The client sends it again later; the server recognises its own change.
      vi.restoreAllMocks();
      const again = await submit(a, boardId, [createNote(id("landed"))], "batch2");
      expect(again.results[0]).toMatchObject({ status: "ok", rev: 1 });
      expect(await storedCount(boardId)).toBe(1);
      expect(await countOnBoard(boardId)).toBe(1);
    });

    it("keeps the element count right when a delete lands but the answer is lost", async () => {
      const { boardId, a } = await twoEditors();
      await submit(a, boardId, [createNote(id("one")), createNote(id("two"), 2)]);
      const real = Element.bulkWrite.bind(Element);
      vi.spyOn(Element, "bulkWrite").mockImplementation(async (...args) => {
        await real(...args);
        throw new Error("answer lost");
      });
      await submit(a, boardId, [{ kind: "delete", id: id("one") }], "batch2");
      expect(await storedCount(boardId)).toBe(1);
      expect(await countOnBoard(boardId)).toBe(1);
    });

    it("asks the sender to try again, and tells nobody, when the board cannot even be read", async () => {
      const { boardId, a, b } = await twoEditors();
      vi.spyOn(Element, "find").mockRejectedValueOnce(blip);

      const reply = await submit(a, boardId, [createNote(id("unread"))]);
      expect(reply.results[0]).toMatchObject({ status: "rejected", reason: "PERSIST_FAILED" });
      await pause();
      expect(eventsOf(b, EVENTS.OPS_APPLIED)).toHaveLength(0);
      expect(eventsOf(b, EVENTS.BOARD_RESYNC)).toHaveLength(0);

      const again = await submit(a, boardId, [createNote(id("unread"))], "batch2");
      expect(again.results[0].status).toBe("ok");
    });

    it("rejects a huge stroke before it gets anywhere near the database", async () => {
      const { boardId, a } = await twoEditors();
      const spy = vi.spyOn(Element, "bulkWrite");
      const points = Array.from({ length: 10_002 }, (_, i) => i % 100); // 5001 points
      const reply = await submit(a, boardId, [
        { kind: "create", id: id("huge"), type: "stroke", z: 1, data: strokeData(points) },
      ]);
      expect(reply.results[0]).toMatchObject({ status: "rejected", reason: "VALIDATION" });
      expect(spy).not.toHaveBeenCalled();
    });

    it("refuses new elements once the board is full, and leaves the count alone", async () => {
      const { boardId, a } = await twoEditors();
      await Board.updateOne({ _id: boardId }, { elementCount: MAX_ELEMENTS_PER_BOARD });
      const reply = await submit(a, boardId, [createNote(id("toomany"))]);
      expect(reply.results[0]).toMatchObject({ status: "rejected", reason: "BOARD_LIMIT" });
      expect(await storedCount(boardId)).toBe(0);
      expect(await countOnBoard(boardId)).toBe(MAX_ELEMENTS_PER_BOARD);
    });
  });

  // --- concurrency and bookkeeping -------------------------------------------------------------

  describe("many changes at once", () => {
    it("gives simultaneous updates to one element strictly increasing revisions, and the last one wins", async () => {
      const { boardId, a, b } = await twoEditors();
      const carol = await kit.newUser("Carol");
      await Membership.create({ boardId, userId: carol.id, role: "viewer" });
      const c = await kit.connectAs(carol);
      await join(c, boardId);
      await submit(a, boardId, [createNote(id("hot"))]);

      const sends = [];
      for (let i = 1; i <= 10; i += 1) {
        sends.push(
          submit(a, boardId, [{ kind: "update", id: id("hot"), patch: { x: i } }], `a${i}`),
        );
        sends.push(
          submit(b, boardId, [{ kind: "update", id: id("hot"), patch: { x: 100 + i } }], `b${i}`),
        );
      }
      const replies = await Promise.all(sends);
      expect(replies.every((reply) => reply.results[0].status === "ok")).toBe(true);

      // The viewer saw every change in the order the server applied it, one revision at a time.
      await waitFor(c, EVENTS.OPS_APPLIED, 21);
      const updates = eventsOf(c, EVENTS.OPS_APPLIED)
        .flatMap((message) => message.ops)
        .filter((op) => op.kind === "update");
      expect(updates.map((op) => op.rev)).toEqual(Array.from({ length: 20 }, (_, i) => i + 2));

      const saved = await Element.findOne({ boardId, id: id("hot") }).lean();
      expect(saved.rev).toBe(21);
      expect(saved.data.x).toBe(updates.at(-1).patch.x); // the last arrival wins
    });

    it("writes lastActivityAt at most every few seconds per board", async () => {
      const { boardId, a } = await twoEditors();
      const long = new Date("2020-01-01T00:00:00Z");
      await Board.updateOne({ _id: boardId }, { lastActivityAt: long });

      await submit(a, boardId, [createNote(id("first"))]);
      const afterFirst = (await Board.findById(boardId)).lastActivityAt;
      expect(afterFirst.getTime()).toBeGreaterThan(long.getTime());

      await Board.updateOne({ _id: boardId }, { lastActivityAt: long });
      await submit(a, boardId, [createNote(id("second"), 2)], "batch2");
      expect((await Board.findById(boardId)).lastActivityAt.getTime()).toBe(long.getTime());
    });
  });

  // --- indexes (M10-10) ------------------------------------------------------------------------

  describe("indexes (M10-10)", () => {
    /** The stages of a query plan, from the outside in. */
    function stagesOf(plan) {
      const stages = [];
      const walk = (node) => {
        if (!node) return;
        stages.push(node.indexName ? `${node.stage}(${node.indexName})` : node.stage);
        walk(node.inputStage);
        (node.inputStages ?? []).forEach(walk);
      };
      walk(plan);
      return stages;
    }
    const planOf = async (query) =>
      stagesOf((await query.explain("queryPlanner")).queryPlanner.winningPlan);

    async function boardWithElements() {
      const owner = await kit.newUser("Owner");
      const boardId = await kit.newBoard(owner);
      const other = await kit.newBoard(owner);
      const docs = (board, count) =>
        Array.from({ length: count }, (_, i) => ({
          boardId: board,
          id: `idx${String(i).padStart(5, "0")}`.padEnd(8, "_"),
          type: "note",
          z: count - i,
          rev: 1,
          createdBy: owner.id,
          data: noteData(),
        }));
      await Element.insertMany([...docs(boardId, 30), ...docs(other, 30)]);
      return boardId;
    }

    it("has the two indexes the design asks for", async () => {
      const indexes = await Element.collection.indexes();
      const byName = Object.fromEntries(indexes.map((index) => [index.name, index]));
      expect(byName.boardId_1_id_1.unique).toBe(true);
      expect(byName.boardId_1_z_1_id_1.key).toEqual({ boardId: 1, z: 1, id: 1 });
    });

    it("reads a whole board with an index scan and no sorting step", async () => {
      const boardId = await boardWithElements();
      const stages = await planOf(Element.find({ boardId }).sort({ id: 1 }));
      expect(stages).toContain("IXSCAN(boardId_1_id_1)");
      expect(stages).not.toContain("COLLSCAN");
      expect(stages).not.toContain("SORT");
    });

    it("reads a board in drawing order straight from the z index", async () => {
      const boardId = await boardWithElements();
      const stages = await planOf(Element.find({ boardId }).sort({ z: 1, id: 1 }));
      expect(stages).toContain("IXSCAN(boardId_1_z_1_id_1)");
      expect(stages).not.toContain("SORT");
    });

    it("finds the elements a change talks about, and updates one, through the (boardId, id) index", async () => {
      const boardId = await boardWithElements();
      const lookup = await planOf(
        Element.find({ boardId, id: { $in: [id("idx00001"), id("idx00002")] } }),
      );
      expect(lookup.join(" ")).toMatch(/IXSCAN\(boardId_1_id_1\)/);
      expect(lookup).not.toContain("COLLSCAN");

      const update = await planOf(Element.find({ boardId, id: "idx00003_" }));
      expect(update).toContain("IXSCAN(boardId_1_id_1)");
    });
  });

  // --- big boards open in chunks (M10-03) ------------------------------------------------------

  describe("big boards open in chunks (M10-03)", () => {
    async function seededBoard(count, { declared = count } = {}) {
      const owner = await kit.newUser("Owner");
      const boardId = await kit.newBoard(owner);
      await Element.insertMany(
        Array.from({ length: count }, (_, i) => ({
          boardId,
          id: `big${String(i).padStart(5, "0")}`.padEnd(8, "_"),
          type: "note",
          z: i + 1,
          rev: 1,
          createdBy: owner.id,
          data: noteData({ text: `n${i}` }),
        })),
      );
      await Board.updateOne({ _id: boardId }, { elementCount: declared });
      return { owner, boardId };
    }

    /** Join and collect the reply plus every chunk up to the last one. */
    async function openAndCollect(client, boardId) {
      const before = eventsOf(client, EVENTS.BOARD_SNAPSHOT_CHUNK).length;
      const reply = await join(client, boardId);
      const chunks = [];
      if (reply.snapshot?.more) {
        for (let i = 0; i < 200; i += 1) {
          chunks.splice(
            0,
            chunks.length,
            ...eventsOf(client, EVENTS.BOARD_SNAPSHOT_CHUNK).slice(before),
          );
          if (chunks.at(-1)?.last) break;
          await pause(20);
        }
      }
      return { reply, chunks };
    }

    it("sends the first part in the reply and the rest as chunks, every element exactly once", async () => {
      const { owner, boardId } = await seededBoard(10);
      const client = await kit.connectAs(owner);
      const { reply, chunks } = await openAndCollect(client, boardId);

      expect(reply.ok).toBe(true);
      expect(reply.elements).toHaveLength(3);
      expect(reply.snapshot).toMatchObject({ more: true, total: 10 });
      expect(chunks.map((chunk) => chunk.seq)).toEqual([1, 2, 3]);
      expect(chunks.map((chunk) => chunk.last)).toEqual([false, false, true]);
      expect(chunks.every((chunk) => chunk.snapshotId === reply.snapshot.id)).toBe(true);
      expect(chunks.every((chunk) => chunk.elements.length <= 3)).toBe(true);

      const ids = [...reply.elements, ...chunks.flatMap((chunk) => chunk.elements)].map(
        (e) => e.id,
      );
      expect(ids).toHaveLength(10);
      expect(new Set(ids).size).toBe(10);
    });

    it("ends with an empty chunk when the board is an exact multiple of the chunk size", async () => {
      const { owner, boardId } = await seededBoard(9);
      const client = await kit.connectAs(owner);
      const { reply, chunks } = await openAndCollect(client, boardId);
      const all = [...reply.elements, ...chunks.flatMap((chunk) => chunk.elements)];
      expect(all).toHaveLength(9);
      expect(chunks.at(-1)).toMatchObject({ last: true, elements: [] });
    });

    it("sends a small board in one reply, with no chunk machinery", async () => {
      const { owner, boardId } = await seededBoard(4);
      const client = await kit.connectAs(owner);
      const reply = await join(client, boardId);
      expect(reply.elements).toHaveLength(4);
      expect(reply.snapshot).toBeUndefined();
      await pause();
      expect(eventsOf(client, EVENTS.BOARD_SNAPSHOT_CHUNK)).toHaveLength(0);
    });

    it("trusts what it finds, not the stored count: a board that is smaller than it says opens in one reply", async () => {
      const { owner, boardId } = await seededBoard(2, { declared: 100 });
      const client = await kit.connectAs(owner);
      const reply = await join(client, boardId);
      expect(reply.elements).toHaveLength(2);
      expect(reply.snapshot).toBeUndefined();
    });

    it("keeps working when somebody leaves in the middle of a big board", async () => {
      const { owner, boardId } = await seededBoard(30);
      const impatient = await kit.connectAs(owner);
      impatient.emit(EVENTS.BOARD_JOIN, { boardId });
      impatient.close();

      const other = await kit.connectAs(owner);
      const { reply, chunks } = await openAndCollect(other, boardId);
      expect(reply.elements.length + chunks.flatMap((c) => c.elements).length).toBe(30);
    });

    it("lets the verify tool check a board that opens in chunks", async () => {
      const { boardId } = await seededBoard(10);
      const report = await verifyBoard({
        boardId,
        env: kit.env,
        url: `http://localhost:${kit.port}`,
      });
      expect(report.ok).toBe(true);
      expect(report.chunks).toBeGreaterThan(0);
      expect(report.counts).toEqual({ socket: 10, database: 10, stored: 10 });
    });
  });

  // --- opening while others draw ---------------------------------------------------------------

  describe("opening a board while others are drawing", () => {
    it("waits for a change that was announced but is not saved yet, so the new person cannot miss it", async () => {
      const { boardId, a } = await twoEditors();
      const real = Element.bulkWrite.bind(Element);
      vi.spyOn(Element, "bulkWrite").mockImplementation(async (...args) => {
        await pause(400); // the save is slow: the change is announced but not stored for a while
        return real(...args);
      });
      const saving = submit(a, boardId, [createNote(id("inflight"))]);
      await pause(100); // announced to the room by now, not yet written

      const carol = await kit.newUser("Carol");
      await Membership.create({ boardId, userId: carol.id, role: "viewer" });
      const c = await kit.connectAs(carol);
      const reply = await join(c, boardId);
      await saving;

      expect(reply.elements.map((element) => element.id)).toContain(id("inflight"));
    });

    it("sends a person everything that changes while their board is being read (nothing falls in the gap)", async () => {
      const { boardId, a } = await twoEditors();
      const carol = await kit.newUser("Carol");
      await Membership.create({ boardId, userId: carol.id, role: "viewer" });
      const c = await kit.connectAs(carol);
      const order = [];
      c.on(EVENTS.OPS_APPLIED, () => order.push("news"));

      slowRead.ms = 500; // reading the board takes a while
      const opening = join(c, boardId).then(() => order.push("board"));
      await pause(150);
      await submit(a, boardId, [createNote(id("during"))]); // drawn while the board is being read
      await opening;

      expect(order).toEqual(["news", "board"]); // the news arrived (and can be applied after the board)
      expect(eventsOf(c, EVENTS.OPS_APPLIED)[0].ops[0].id).toBe(id("during"));
    });
  });

  // --- shutting down (M10-06) -------------------------------------------------------------------

  describe("shutting down (M10-06)", () => {
    it("finishes and answers the changes being saved, and refuses new ones", async () => {
      const owner = await kit.newUser("Owner");
      const boardId = await kit.newBoard(owner);
      const service = createElementService({});
      const real = Element.bulkWrite.bind(Element);
      vi.spyOn(Element, "bulkWrite").mockImplementation(async (...args) => {
        await pause(300);
        return real(...args);
      });

      const inFlight = service.applyOps(boardId, owner.id, [createNote(id("saving"))]);
      await pause(50);
      const draining = service.drain();
      const late = await service.applyOps(boardId, owner.id, [createNote(id("toolate"))]);
      await draining;

      expect((await inFlight).results[0].status).toBe("ok");
      expect(late.results[0]).toMatchObject({ status: "rejected", reason: "PERSIST_FAILED" });
      expect(late.applied).toEqual([]);
      const ids = (await Element.find({ boardId }).lean()).map((doc) => doc.id);
      expect(ids).toEqual([id("saving")]);
    });
  });

  // --- several batches saved together (M14) ------------------------------------------------------

  describe("saving several batches together (M14)", () => {
    /** A service whose database writes take a while, so that later batches have to wait. */
    function slowService() {
      const service = createElementService({});
      const real = Element.bulkWrite.bind(Element);
      const bulkWrite = vi.spyOn(Element, "bulkWrite").mockImplementation(async (...args) => {
        await pause(200);
        return real(...args);
      });
      return { service, bulkWrite };
    }

    it("saves the batches that waited with one write, and still answers each caller on its own", async () => {
      const { alice, bob, boardId } = await twoEditors();
      const { service, bulkWrite } = slowService();

      const first = service.applyOps(boardId, alice.id, [createNote(id("first"))]);
      await vi.waitFor(() => expect(bulkWrite).toHaveBeenCalledTimes(1)); // the first batch is being written; the next three have to wait
      const second = service.applyOps(boardId, alice.id, [createNote(id("second"), 2)]);
      const third = service.applyOps(boardId, bob.id, [createNote(id("third"), 3)]);
      const invalid = service.applyOps(boardId, bob.id, [{ opId: "bad", kind: "create" }]);
      const answers = await Promise.all([first, second, third, invalid]);

      expect(bulkWrite).toHaveBeenCalledTimes(2); // the first alone, then the three that waited
      expect(answers.map((answer) => answer.results.map((r) => r.status))).toEqual([
        ["ok"],
        ["ok"],
        ["ok"],
        ["rejected"],
      ]);
      expect(answers[3].results[0].reason).toBe("VALIDATION");
      expect(answers.every((answer) => !answer.persistFailed)).toBe(true);
      expect(answers[2].applied).toHaveLength(1); // each caller is told only about its own changes

      const stored = await Element.find({ boardId }).lean();
      const owners = Object.fromEntries(stored.map((doc) => [doc.id, String(doc.createdBy)]));
      expect(owners).toEqual({
        [id("first")]: String(alice.id),
        [id("second")]: String(alice.id),
        [id("third")]: String(bob.id), // the person who sent it, not whoever was saved with it
      });
      expect(await countOnBoard(boardId)).toBe(3);
    });

    it("when the write fails, every waiting caller that had changes is told, the others are not", async () => {
      const { alice, bob, boardId } = await twoEditors();
      const { service, bulkWrite } = slowService();

      const first = service.applyOps(boardId, alice.id, [createNote(id("first"))]);
      await vi.waitFor(() => expect(bulkWrite).toHaveBeenCalledTimes(1));
      bulkWrite.mockRejectedValue(new Error("database hiccup")); // later writes fail, the retry too
      const second = service.applyOps(boardId, alice.id, [createNote(id("second"), 2)]);
      const third = service.applyOps(boardId, bob.id, [createNote(id("third"), 3)]);
      const invalid = service.applyOps(boardId, bob.id, [{ opId: "bad", kind: "create" }]);
      const [a1, a2, a3, a4] = await Promise.all([first, second, third, invalid]);

      expect(a1.results[0].status).toBe("ok");
      for (const failed of [a2, a3]) {
        expect(failed.persistFailed).toBe(true);
        expect(failed.results[0]).toMatchObject({ status: "rejected", reason: "PERSIST_FAILED" });
      }
      expect(a4.persistFailed).toBe(false); // it had nothing to save
      expect((await Element.find({ boardId }).lean()).map((doc) => doc.id)).toEqual([id("first")]);
      expect(await countOnBoard(boardId)).toBe(1); // the stored count was put right again
    });
  });

  // --- the checking tool -----------------------------------------------------------------------

  describe("verify:board", () => {
    it("says everything matches for a healthy board", async () => {
      const { boardId, a } = await twoEditors();
      await submit(a, boardId, [createNote(id("a")), createNote(id("b"), 2)]);
      const report = await verifyBoard({
        boardId,
        env: kit.env,
        url: `http://localhost:${kit.port}`,
      });
      expect(report.ok).toBe(true);
      expect(report.counts).toEqual({ socket: 2, database: 2, stored: 2 });
    });

    it("reports a wrong element count, and does not disturb the owner's last-opened time", async () => {
      const { alice, boardId, a } = await twoEditors();
      await submit(a, boardId, [createNote(id("a"))]);
      await Board.updateOne({ _id: boardId }, { elementCount: 7 });
      const before = (await Membership.findOne({ boardId, userId: alice.id })).lastOpenedAt;

      const report = await verifyBoard({
        boardId,
        env: kit.env,
        url: `http://localhost:${kit.port}`,
      });
      expect(report.ok).toBe(false);
      expect(report.countOk).toBe(false);
      expect(report.diff.ok).toBe(true);
      expect((await Membership.findOne({ boardId, userId: alice.id })).lastOpenedAt).toEqual(
        before,
      );
    });

    it("refuses a board that does not exist", async () => {
      await expect(
        verifyBoard({ boardId: "0".repeat(24), env: kit.env, url: `http://localhost:${kit.port}` }),
      ).rejects.toThrow(/No board/);
    });
  });
});
