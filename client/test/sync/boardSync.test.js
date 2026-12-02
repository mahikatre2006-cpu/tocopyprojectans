import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EVENTS } from "@boardly/shared";
import { ElementStore } from "../../src/features/canvas/ElementStore.js";
import { History } from "../../src/features/canvas/history/History.js";
import { BoardSync } from "../../src/features/canvas/sync/BoardSync.js";
import { GhostLayer } from "../../src/features/canvas/sync/GhostLayer.js";
import { makeEngine, idOf } from "../canvas/helpers.js";

// BoardSync is tested against a pretend connection: FakeClient records what BoardSync sends and
// lets each test play the part of the server.

class FakeClient {
  constructor() {
    this.listeners = new Map();
    this.state = "connecting";
    this.connected = false;
    this.joinReply = { ok: true, role: "editor", elements: [] };
    this.joins = 0;
    this.batches = []; // what was submitted: { batchId, ops, resolve, reject }
    this.volatile = []; // [event, payload]
    this.closed = false;
    this.autoAck = false;
  }

  on(event, listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(listener);
    return () => this.listeners.get(event).delete(listener);
  }

  /** Play the server (or the connection) sending something. */
  serverSends(event, payload) {
    this.listeners.get(event)?.forEach((listener) => listener(payload));
  }

  connect() {
    this.connected = true;
    this.state = "connected";
    this.serverSends("state", "connected");
    this.serverSends("connect");
  }

  drop() {
    this.connected = false;
    this.state = "reconnecting";
    this.serverSends("state", "reconnecting");
  }

  joinBoard() {
    this.joins += 1;
    return Promise.resolve(this.joinReply);
  }

  submitOps(boardId, batchId, ops) {
    return new Promise((resolve, reject) => {
      const batch = { boardId, batchId, ops, resolve, reject };
      this.batches.push(batch);
      if (this.autoAck) batch.resolve(okReply(batch));
    });
  }

  sendVolatile(event, payload) {
    this.volatile.push([event, payload]);
  }

  close() {
    this.closed = true;
  }
}

const okReply = (batch) => ({
  ok: true,
  batchId: batch.batchId,
  results: batch.ops.map((op) => ({
    opId: op.opId,
    status: "ok",
    rev: op.kind === "delete" ? undefined : 1,
  })),
});

const noteData = (overrides = {}) => ({
  x: 0,
  y: 0,
  w: 200,
  h: 200,
  text: "",
  color: "#A8EFCF",
  fontSize: 18,
  ...overrides,
});
const note = (n, overrides) => ({ id: idOf(n), type: "note", z: n, data: noteData(overrides) });
const withRev = (element, rev = 1) => ({ ...element, rev });
const createOp = (n, overrides) => ({ kind: "create", ...note(n, overrides) });

/** Everything a test needs, already started and joined. */
async function setup({
  role = "editor",
  elements = [],
  joinReply,
  presence = null,
  cursors = null,
  browser = null,
  onRemote = undefined,
} = {}) {
  const client = new FakeClient();
  client.joinReply = joinReply ?? { ok: true, role, elements: elements.map((e) => withRev(e)) };
  const store = new ElementStore();
  const engine = makeEngine();
  const ghosts = new GhostLayer({ engine, store });
  const reports = [];
  const calls = { role: [], renamed: [], closed: [] };
  const sync = new BoardSync({
    boardId: "b".repeat(24),
    role,
    store,
    ghosts,
    client,
    report: (change) => reports.push(change),
    onRoleChanged: (r) => calls.role.push(r),
    onRenamed: (name) => calls.renamed.push(name),
    onClosed: (reason) => calls.closed.push(reason),
    presence,
    cursors,
    browser,
    onRemote,
  });
  sync.start();
  await vi.advanceTimersByTimeAsync(0); // let the join finish
  const lastReport = (key) => reports.findLast((report) => key in report)?.[key];
  return { client, store, sync, ghosts, engine, reports, calls, lastReport };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("opening the board", () => {
  it("joins when connected and shows the saved elements", async () => {
    const { client, store, lastReport } = await setup({ elements: [note(1), note(2)] });
    expect(client.joins).toBe(1);
    expect(store.size).toBe(2);
    expect(lastReport("phase")).toBe("ready");
  });

  it("shows an error and stops when the board cannot be opened", async () => {
    const { client, lastReport } = await setup({ joinReply: { ok: false, code: "NOT_FOUND" } });
    expect(lastReport("phase")).toBe("error");
    expect(lastReport("error")).toMatch(/does not exist|access/);
    client.connect(); // even a reconnect does not retry a board that is not there
    await vi.advanceTimersByTimeAsync(0);
    expect(client.joins).toBe(2); // asked again by the reconnect...
    expect(lastReport("phase")).toBe("error"); // ...and still told no
  });

  it("takes the role the server reports", async () => {
    const { calls } = await setup({
      role: "editor",
      joinReply: { ok: true, role: "viewer", elements: [] },
    });
    expect(calls.role).toEqual(["viewer"]);
  });
});

describe("sending changes", () => {
  it("sends the first change at once and tracks it until the server confirms", async () => {
    const { client, store, lastReport } = await setup();
    store.apply([createOp(1)]);

    expect(client.batches).toHaveLength(1);
    expect(client.batches[0].ops[0]).toMatchObject({ kind: "create", id: idOf(1) });
    expect(client.batches[0].ops[0].opId).toBeTruthy();
    expect(lastReport("pending")).toBe(1);

    client.batches[0].resolve(okReply(client.batches[0]));
    await vi.advanceTimersByTimeAsync(0);
    expect(lastReport("pending")).toBe(0);
  });

  it("groups changes made within 50 ms into one batch", async () => {
    const { client, store } = await setup();
    store.apply([createOp(1)]);
    store.apply([createOp(2)]);
    store.apply([createOp(3)]);
    expect(client.batches).toHaveLength(1); // the first went out at once
    await vi.advanceTimersByTimeAsync(60);
    expect(client.batches).toHaveLength(2);
    expect(client.batches[1].ops.map((op) => op.id)).toEqual([idOf(2), idOf(3)]);
  });

  it("does not send changes that came from other people back to the server", async () => {
    const { client, store } = await setup();
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "create", ...note(1), rev: 1 }] });
    expect(store.size).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(0);
  });

  it("does not send the snapshot back either", async () => {
    const { client } = await setup({ elements: [note(1)] });
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(0);
  });

  it("sends nothing for a viewer, and queues nothing", async () => {
    const { client, store, lastReport } = await setup({ role: "viewer" });
    store.apply([createOp(1)]); // cannot happen through the UI, but must not reach the server
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(0);
    expect(lastReport("pending")).not.toBe(1);
  });

  it("tells the person when a change was refused, and reloads the board to undo it", async () => {
    const { client, store, lastReport } = await setup();
    store.apply([createOp(1)]);
    const batch = client.batches[0];
    batch.resolve({
      ok: true,
      batchId: batch.batchId,
      results: [{ opId: batch.ops[0].opId, status: "rejected", reason: "FORBIDDEN" }],
    });
    await vi.advanceTimersByTimeAsync(200);

    expect(lastReport("notice")).toMatch(/permission/);
    expect(client.joins).toBe(2); // reloaded
    expect(store.size).toBe(0); // the refused element is gone again
    expect(lastReport("pending")).toBe(0);
  });

  it("keeps a change that could not be saved right now and sends it again", async () => {
    const { client, store } = await setup();
    store.apply([createOp(1)]);
    const batch = client.batches[0];
    batch.resolve({
      ok: true,
      batchId: batch.batchId,
      results: [{ opId: batch.ops[0].opId, status: "rejected", reason: "PERSIST_FAILED" }],
    });
    await vi.advanceTimersByTimeAsync(2100);

    expect(client.batches).toHaveLength(2);
    expect(client.batches[1].ops[0].opId).toBe(batch.ops[0].opId); // the very same change
    expect(client.joins).toBe(1); // no reload
  });

  it("sends a batch again when no answer comes", async () => {
    const { client, store } = await setup();
    store.apply([createOp(1)]);
    client.batches[0].reject(new Error("timeout"));
    await vi.advanceTimersByTimeAsync(2100);
    expect(client.batches).toHaveLength(2);
    expect(client.batches[1].ops[0].id).toBe(idOf(1));
  });
});

describe("changes from other people", () => {
  it("applies creates, updates and deletes", async () => {
    const { client, store } = await setup();
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "create", ...note(1), rev: 1 }] });
    client.serverSends(EVENTS.OPS_APPLIED, {
      ops: [{ kind: "update", id: idOf(1), patch: { x: 50 }, rev: 2 }],
    });
    expect(store.get(idOf(1)).data.x).toBe(50);
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "delete", id: idOf(1) }] });
    expect(store.size).toBe(0);
  });

  it("ignores news it already has (a revision that is not newer)", async () => {
    const { client, store } = await setup({ elements: [note(1, { x: 10 })] });
    client.serverSends(EVENTS.OPS_APPLIED, {
      ops: [{ kind: "update", id: idOf(1), patch: { x: 999 }, rev: 1 }],
    });
    expect(store.get(idOf(1)).data.x).toBe(10);
  });

  it("reloads the board when an update talks about something it does not have", async () => {
    const { client } = await setup();
    client.serverSends(EVENTS.OPS_APPLIED, {
      ops: [{ kind: "update", id: idOf(9), patch: { x: 1 }, rev: 4 }],
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(client.joins).toBe(2);
  });

  it("shows a stroke somebody is drawing, then replaces it with the saved one", async () => {
    const { client, store, ghosts } = await setup();
    const id = idOf(5);
    const style = { color: "#FF6B6B", width: 4, opacity: 1 };
    client.serverSends(EVENTS.STROKE_PROGRESS, {
      id,
      by: "u2",
      style,
      pts: [0, 0, 5, 5],
      start: true,
    });
    client.serverSends(EVENTS.STROKE_PROGRESS, { id, by: "u2", style, pts: [9, 9], seq: 1 });
    expect(ghosts.strokes.get(`u2:${id}`).points).toEqual([0, 0, 5, 5, 9, 9]);

    const saved = {
      kind: "create",
      id,
      type: "stroke",
      z: 1,
      rev: 1,
      data: { x: 0, y: 0, points: [0, 0, 9, 9], color: "#FF6B6B", width: 4, opacity: 1 },
    };
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [saved] });
    expect(ghosts.size).toBe(0);
    expect(store.has(id)).toBe(true);

    // A progress message that arrives late must not bring the ghost back.
    client.serverSends(EVENTS.STROKE_PROGRESS, { id, by: "u2", style, pts: [1, 1], seq: 2 });
    expect(ghosts.size).toBe(0);
  });

  it("drops a ghost stroke that nobody has mentioned for a while", async () => {
    const { client, ghosts } = await setup();
    const style = { color: "#FF6B6B", width: 4, opacity: 1 };
    client.serverSends(EVENTS.STROKE_PROGRESS, { id: idOf(5), by: "u2", style, pts: [0, 0] });
    expect(ghosts.size).toBe(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(ghosts.size).toBe(0);
  });

  it("shows another person's drag, and puts the element back when the preview expires", async () => {
    const { client, store, engine } = await setup({ elements: [note(1, { x: 0 })] });
    client.serverSends(EVENTS.ELEMENT_PREVIEW, {
      id: idOf(1),
      by: "u2",
      kind: "patch",
      patch: { x: 80 },
    });
    expect(engine.getElement(idOf(1)).data.x).toBe(80);
    expect(store.get(idOf(1)).data.x).toBe(0); // nothing stored

    await vi.advanceTimersByTimeAsync(4000);
    expect(engine.getElement(idOf(1)).data.x).toBe(0);
  });
});

describe("losing and regaining the connection", () => {
  it("keeps working offline, then catches up: reload, show waiting changes on top, send them", async () => {
    const { client, store, lastReport } = await setup({ elements: [note(1)] });
    client.drop();
    expect(lastReport("connection")).toBe("reconnecting");

    store.apply([createOp(2)]); // drawn while offline
    expect(client.batches).toHaveLength(0);
    expect(lastReport("pending")).toBe(1);

    // Meanwhile somebody else added an element on the server.
    client.joinReply = { ok: true, role: "editor", elements: [withRev(note(1)), withRev(note(3))] };
    client.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(
      store
        .list()
        .map((e) => e.id)
        .sort(),
    ).toEqual([idOf(1), idOf(2), idOf(3)].sort());
    expect(client.batches).toHaveLength(1);
    expect(client.batches[0].ops.map((op) => op.id)).toEqual([idOf(2)]);
  });

  it("does not send a create twice when the first attempt got through before the drop", async () => {
    const { client, store } = await setup();
    store.apply([createOp(1)]);
    expect(client.batches).toHaveLength(1); // sent, never answered
    client.drop();

    client.joinReply = { ok: true, role: "editor", elements: [withRev(note(1))] };
    client.connect();
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(1); // the server already has it: nothing to resend
    expect(store.size).toBe(1);
  });

  it("resends changes that were in flight when the line dropped", async () => {
    const { client, store } = await setup();
    store.apply([createOp(1)]);
    client.drop();
    client.connect();
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(2);
    expect(client.batches[1].ops[0].opId).toBe(client.batches[0].ops[0].opId);
  });

  it("drops a waiting change to something that was deleted in the meantime", async () => {
    const { client, store } = await setup({ elements: [note(1)] });
    client.drop();
    store.apply([{ kind: "update", id: idOf(1), patch: { x: 5 } }]);
    client.joinReply = { ok: true, role: "editor", elements: [] }; // someone deleted it
    client.connect();
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(0);
    expect(store.size).toBe(0);
  });
});

describe("roles and the board itself", () => {
  it("stops sending and forgets waiting changes when you become a viewer", async () => {
    const { client, store, calls, lastReport } = await setup();
    client.drop();
    store.apply([createOp(1)]);
    client.serverSends(EVENTS.MEMBER_ROLE_CHANGED, { boardId: "x", role: "viewer" });
    expect(calls.role).toEqual(["viewer"]);
    expect(lastReport("pending")).toBe(0);

    client.connect();
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(0);
  });

  it("starts sending when you become an editor", async () => {
    const { client, store, calls } = await setup({ role: "viewer" });
    client.serverSends(EVENTS.MEMBER_ROLE_CHANGED, { boardId: "x", role: "editor" });
    expect(calls.role).toEqual(["editor"]);
    store.apply([createOp(1)]);
    expect(client.batches).toHaveLength(1);
  });

  it("reports a rename, a deletion and a removal", async () => {
    const { client, calls } = await setup();
    client.serverSends(EVENTS.BOARD_RENAMED, { boardId: "x", name: "New" });
    client.serverSends(EVENTS.BOARD_DELETED, { boardId: "x" });
    client.serverSends(EVENTS.MEMBER_REMOVED, { boardId: "x" });
    expect(calls.renamed).toEqual(["New"]);
    expect(calls.closed).toEqual(["deleted", "removed"]);
  });

  it("reloads on a resync request, once even if asked several times", async () => {
    const { client } = await setup();
    client.serverSends(EVENTS.BOARD_RESYNC, {});
    client.serverSends(EVENTS.BOARD_RESYNC, {});
    client.serverSends(EVENTS.BOARD_RESYNC, {});
    await vi.advanceTimersByTimeAsync(300);
    expect(client.joins).toBe(2);
  });
});

describe("showing others what you are doing", () => {
  const style = { color: "#F1F5F9", width: 4, opacity: 1 };

  it("sends only the new points of a stroke, in order, flagging the start and the end", async () => {
    const { client, sync } = await setup();
    const points = [0, 0, 1, 1];
    sync.broadcast.strokeProgress(idOf(1), style, points);
    points.push(2, 2);
    sync.broadcast.strokeProgress(idOf(1), style, points); // within the pause: waits
    expect(client.volatile).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(60);
    points.push(3, 3);
    sync.broadcast.strokeProgress(idOf(1), style, points, { end: true });

    const messages = client.volatile.map(([, message]) => message);
    expect(messages.map((m) => m.pts)).toEqual([
      [0, 0, 1, 1],
      [2, 2],
      [3, 3],
    ]);
    expect(messages.map((m) => m.seq)).toEqual([0, 1, 2]);
    expect(messages[0].start).toBe(true);
    expect(messages[1].start).toBeUndefined();
    expect(messages[2].end).toBe(true);
    expect(client.volatile.every(([event]) => event === EVENTS.STROKE_PROGRESS)).toBe(true);
  });

  it("splits a long burst of points into messages under the size limit", async () => {
    const { client, sync } = await setup();
    const points = Array.from({ length: 1500 }, (_, i) => i);
    sync.broadcast.strokeProgress(idOf(1), style, points, { end: true });
    const sizes = client.volatile.map(([, message]) => message.pts.length);
    expect(sizes).toEqual([600, 600, 300]);
    expect(client.volatile.at(-1)[1].end).toBe(true);
    expect(client.volatile[0][1].end).toBeUndefined();
  });

  it("tells the others when a stroke is abandoned", async () => {
    const { client, sync } = await setup();
    sync.broadcast.strokeProgress(idOf(1), style, [0, 0]);
    sync.broadcast.strokeProgress(idOf(1), style, [0, 0], { cancel: true });
    expect(client.volatile.at(-1)[1].cancel).toBe(true);
  });

  it("shares nothing as a viewer", async () => {
    const { client, sync } = await setup({ role: "viewer" });
    sync.broadcast.strokeProgress(idOf(1), style, [0, 0, 1, 1]);
    sync.broadcast.elementPreview(idOf(1), { x: 1 });
    expect(client.volatile).toHaveLength(0);
  });

  it("sends only the latest drag position of each 50 ms", async () => {
    const { client, sync } = await setup();
    sync.broadcast.elementPreview(idOf(1), { x: 1 });
    sync.broadcast.elementPreview(idOf(1), { x: 2 });
    sync.broadcast.elementPreview(idOf(1), { x: 3 });
    await vi.advanceTimersByTimeAsync(60);
    expect(client.volatile.map(([, m]) => m.patch)).toEqual([{ x: 1 }, { x: 3 }]);
  });

  it("does not send a late preview after the drag ended, but can send the restore", async () => {
    const { client, sync } = await setup();
    sync.broadcast.elementPreview(idOf(1), { x: 1 });
    sync.broadcast.elementPreview(idOf(1), { x: 2 });
    sync.broadcast.elementPreviewEnd();
    await vi.advanceTimersByTimeAsync(100);
    expect(client.volatile).toHaveLength(1);

    sync.broadcast.elementPreviewEnd({ id: idOf(1), patch: { x: 0 } });
    expect(client.volatile.at(-1)[1].patch).toEqual({ x: 0 });
  });
});

describe("leaving", () => {
  it("closes the connection at once when nothing is waiting", async () => {
    const { client, sync } = await setup();
    sync.destroy();
    expect(client.closed).toBe(true);
  });

  it("gives waiting changes a chance to be confirmed before closing", async () => {
    const { client, store, sync } = await setup();
    store.apply([createOp(1)]);
    sync.destroy();
    expect(client.closed).toBe(false);

    client.batches[0].resolve(okReply(client.batches[0]));
    await vi.advanceTimersByTimeAsync(0);
    expect(client.closed).toBe(true);
  });

  it("gives up waiting after a few seconds", async () => {
    const { client, store, sync } = await setup();
    store.apply([createOp(1)]);
    sync.destroy();
    await vi.advanceTimersByTimeAsync(3100);
    expect(client.closed).toBe(true);
  });

  it("asks the browser to confirm leaving while changes are unsaved", async () => {
    const listeners = {};
    const browser = {
      addEventListener: (name, fn) => (listeners[name] = fn),
      removeEventListener: () => {},
    };
    const client = new FakeClient();
    const store = new ElementStore();
    const sync = new BoardSync({
      boardId: "b".repeat(24),
      role: "editor",
      store,
      ghosts: new GhostLayer({ engine: makeEngine(), store }),
      client,
      browser,
    });
    sync.start();
    await vi.advanceTimersByTimeAsync(0);

    const event = { preventDefault: vi.fn(), returnValue: undefined };
    listeners.beforeunload(event);
    expect(event.preventDefault).not.toHaveBeenCalled(); // nothing waiting: leave freely

    store.apply([createOp(1)]);
    listeners.beforeunload(event);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});

/** A pretend window: it only needs listener methods and a document. */
const fakeBrowser = (document) => ({
  document: Object.assign(document, {
    addEventListener: document.addEventListener ?? (() => {}),
    removeEventListener: () => {},
  }),
  addEventListener() {},
  removeEventListener() {},
});

describe("people and pointers (M9)", () => {
  const person = (userId, displayName = "Alex") => ({
    userId,
    displayName,
    color: "#FF6B6B",
    role: "editor",
    connections: 1,
  });

  function fakePresence() {
    return { reset: vi.fn(), joined: vi.fn(), left: vi.fn(), role: vi.fn() };
  }
  function fakeCursors() {
    return { move: vi.fn(), remove: vi.fn(), clear: vi.fn() };
  }

  it("gives the presence tracker the list from the join reply", async () => {
    const presence = fakePresence();
    const you = { userId: "me", displayName: "Me", color: "#38D9A9" };
    await setup({
      presence,
      joinReply: { ok: true, role: "editor", elements: [], you, presence: [person("a")] },
    });
    expect(presence.reset).toHaveBeenCalledWith(you, [person("a")]);
  });

  it("passes arrivals, departures and role changes on, and removes a leaver's cursor", async () => {
    const presence = fakePresence();
    const cursors = fakeCursors();
    const { client } = await setup({ presence, cursors });

    client.serverSends(EVENTS.PRESENCE_JOIN, person("a"));
    client.serverSends(EVENTS.PRESENCE_ROLE, { userId: "a", role: "viewer" });
    client.serverSends(EVENTS.PRESENCE_LEAVE, { userId: "a" });

    expect(presence.joined).toHaveBeenCalledWith(person("a"));
    expect(presence.role).toHaveBeenCalledWith("a", "viewer");
    expect(presence.left).toHaveBeenCalledWith("a");
    expect(cursors.remove).toHaveBeenCalledWith("a");
  });

  it("moves and removes cursors as the server says, and clears them when the board is reloaded", async () => {
    const cursors = fakeCursors();
    const { client } = await setup({ cursors });
    expect(cursors.clear).toHaveBeenCalledTimes(1); // the first load

    client.serverSends(EVENTS.CURSOR_UPDATE, { userId: "a", x: 10, y: 20 });
    client.serverSends(EVENTS.CURSOR_LEAVE, { userId: "a" });
    expect(cursors.move).toHaveBeenCalledWith("a", 10, 20);
    expect(cursors.remove).toHaveBeenCalledWith("a");

    client.serverSends(EVENTS.BOARD_RESYNC, {});
    await vi.advanceTimersByTimeAsync(300);
    expect(cursors.clear).toHaveBeenCalledTimes(2);
  });

  it("works without a presence tracker or cursor state (they are optional)", async () => {
    const { client } = await setup();
    expect(() => {
      client.serverSends(EVENTS.PRESENCE_JOIN, person("a"));
      client.serverSends(EVENTS.CURSOR_UPDATE, { userId: "a", x: 1, y: 1 });
    }).not.toThrow();
  });

  describe("sharing your own pointer", () => {
    it("sends the position at once, then at most every 40 ms, rounded to one decimal", async () => {
      const { client, sync } = await setup();
      sync.broadcast.cursor({ x: 10.04, y: 20.06 });
      sync.broadcast.cursor({ x: 11, y: 21 });
      sync.broadcast.cursor({ x: 12.34, y: 22 });
      expect(client.volatile).toEqual([
        [EVENTS.CURSOR_MOVE, { boardId: "b".repeat(24), x: 10, y: 20.1 }],
      ]);

      await vi.advanceTimersByTimeAsync(50);
      expect(client.volatile).toHaveLength(2); // only the newest of the two waiting
      expect(client.volatile[1][1]).toMatchObject({ x: 12.3, y: 22 });
    });

    it("does not repeat a position that has not changed", async () => {
      const { client, sync } = await setup();
      sync.broadcast.cursor({ x: 5, y: 5 });
      await vi.advanceTimersByTimeAsync(50);
      sync.broadcast.cursor({ x: 5.01, y: 5.02 }); // the same spot after rounding
      await vi.advanceTimersByTimeAsync(50);
      expect(client.volatile).toHaveLength(1);
    });

    it("works for viewers too", async () => {
      const { client, sync } = await setup({ role: "viewer" });
      sync.broadcast.cursor({ x: 1, y: 2 });
      expect(client.volatile).toHaveLength(1);
      expect(client.volatile[0][0]).toBe(EVENTS.CURSOR_MOVE);
    });

    it("tells the others when the pointer leaves, and sends the next move even from the same spot", async () => {
      const { client, sync } = await setup();
      sync.broadcast.cursor({ x: 1, y: 1 });
      sync.broadcast.cursorLeave();
      expect(client.volatile.at(-1)).toEqual([EVENTS.CURSOR_LEAVE, { boardId: "b".repeat(24) }]);

      await vi.advanceTimersByTimeAsync(50);
      sync.broadcast.cursor({ x: 1, y: 1 });
      expect(client.volatile.at(-1)[0]).toBe(EVENTS.CURSOR_MOVE);
    });

    it("sends nothing before the board is open or while the tab is hidden", async () => {
      const client = new FakeClient();
      client.connect = () => {}; // never connects, so the board never opens
      const store = new ElementStore();
      const early = new BoardSync({
        boardId: "b".repeat(24),
        role: "editor",
        store,
        ghosts: new GhostLayer({ engine: makeEngine(), store }),
        client,
        browser: null,
      });
      early.start();
      early.broadcast.cursor({ x: 1, y: 1 });
      early.broadcast.cursorLeave();
      expect(client.volatile).toHaveLength(0);

      const document = { visibilityState: "visible" };
      const { client: live, sync } = await setup({ browser: fakeBrowser(document) });
      document.visibilityState = "hidden";
      sync.broadcast.cursor({ x: 1, y: 1 });
      expect(live.volatile.filter(([event]) => event === EVENTS.CURSOR_MOVE)).toHaveLength(0);
    });

    it("withdraws the pointer when the tab becomes hidden", async () => {
      const listeners = {};
      const document = {
        visibilityState: "visible",
        addEventListener: (name, fn) => (listeners[name] = fn),
        removeEventListener: () => {},
      };
      const { client } = await setup({ browser: fakeBrowser(document) });
      document.visibilityState = "hidden";
      listeners.visibilitychange();
      expect(client.volatile.at(-1)[0]).toBe(EVENTS.CURSOR_LEAVE);
    });
  });
});

describe("opening a board while others are drawing (M10)", () => {
  /** A board whose join answer is held back until the test lets it through. */
  async function slowOpen({ elements = [], reply } = {}) {
    const ctx = await setup({ elements: [] }); // joined once already; we will join again below
    ctx.client.drop();
    const answer = reply ?? { ok: true, role: "editor", elements: elements.map((e) => withRev(e)) };
    let release;
    ctx.client.joinBoard = () => {
      ctx.client.joins += 1;
      return new Promise((resolve) => (release = () => resolve(answer)));
    };
    ctx.client.connect(); // reconnecting starts a new load, which now waits for us
    await vi.advanceTimersByTimeAsync(0);
    return { ...ctx, answer, release: async () => (release(), vi.advanceTimersByTimeAsync(0)) };
  }

  it("holds back changes that arrive before the board and applies the newer ones after it", async () => {
    const { client, store, release } = await slowOpen({
      elements: [note(1, { x: 10 }), note(2, { x: 20 })],
    });

    // Somebody changes things while our copy of the board is still on its way.
    client.serverSends(EVENTS.OPS_APPLIED, {
      ops: [{ kind: "update", id: idOf(1), patch: { x: 111 }, rev: 2 }], // newer than the board copy
    });
    client.serverSends(EVENTS.OPS_APPLIED, {
      ops: [{ kind: "update", id: idOf(2), patch: { x: 222 }, rev: 1 }], // the copy already has it
    });
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "create", ...note(3), rev: 1 }] });
    expect(store.size).toBe(0); // nothing is shown yet: held back

    await release();
    expect(store.get(idOf(1)).data.x).toBe(111);
    expect(store.get(idOf(2)).data.x).toBe(20); // the old news did not overwrite the newer copy
    expect(store.has(idOf(3))).toBe(true);
  });

  it("applies a held-back delete after the board arrives", async () => {
    const { client, store, release } = await slowOpen({ elements: [note(1)] });
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "delete", id: idOf(1) }] });
    await release();
    expect(store.size).toBe(0);
  });

  it("shows your own waiting changes on top of everything others did meanwhile", async () => {
    const { client, store, release, sync } = await slowOpen({ elements: [note(1, { x: 10 })] });
    store.apply([createOp(5)]); // drawn offline before the board arrived

    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "create", ...note(3), rev: 1 }] });
    await release();

    expect(
      store
        .list()
        .map((e) => e.id)
        .sort(),
    ).toEqual([idOf(1), idOf(3), idOf(5)].sort());
    expect(sync.queue.size).toBe(1);
    expect(client.batches.at(-1).ops[0].id).toBe(idOf(5));
  });

  it("does not hold back changes once the board has arrived", async () => {
    const { client, store, release } = await slowOpen({ elements: [note(1)] });
    await release();
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "create", ...note(2), rev: 1 }] });
    expect(store.has(idOf(2))).toBe(true);
  });

  it("forgets held-back changes when the connection drops and the board is loaded again", async () => {
    const { client, store, release, answer } = await slowOpen({ elements: [note(1)] });
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "create", ...note(9), rev: 1 }] });
    client.drop(); // gone before the board arrived
    client.connect();
    await vi.advanceTimersByTimeAsync(0);
    await release();
    expect(answer.elements).toHaveLength(1);
    expect(store.has(idOf(9))).toBe(false); // the new load's copy decides
  });
});

describe("big boards arriving in chunks (M10-03)", () => {
  const BOARD = "b".repeat(24);
  const chunkOf = (snapshotId, seq, numbers, last) => ({
    boardId: BOARD,
    snapshotId,
    seq,
    elements: numbers.map((n) => withRev(note(n))),
    last,
  });

  /** A board whose first reply says "more is coming". */
  async function chunkedOpen({ first = [1, 2], role = "editor" } = {}) {
    const reply = {
      ok: true,
      role,
      elements: first.map((n) => withRev(note(n))),
      snapshot: { id: 7, more: true, total: 6 },
    };
    const ctx = await setup({ joinReply: reply });
    return ctx;
  }

  it("shows the first part at once but is not ready until the last chunk", async () => {
    const { store, client, lastReport } = await chunkedOpen();
    expect(store.size).toBe(2);
    expect(lastReport("phase")).toBe("joining");
    expect(lastReport("loaded")).toBe(2);
    expect(lastReport("total")).toBe(6);

    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 1, [3, 4], false));
    expect(store.size).toBe(4);
    expect(lastReport("loaded")).toBe(4);
    expect(lastReport("phase")).toBe("joining");

    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 2, [5, 6], true));
    expect(store.size).toBe(6);
    expect(lastReport("phase")).toBe("ready");
    expect(lastReport("loaded")).toBe(0);
  });

  it("does not send your changes until the whole board is here", async () => {
    const { store, client } = await chunkedOpen();
    store.apply([createOp(20)]);
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(0);

    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 1, [3], true));
    expect(client.batches).toHaveLength(1);
    expect(client.batches[0].ops[0].id).toBe(idOf(20));
  });

  it("holds back live changes during the load and applies the newer ones at the end", async () => {
    const { store, client } = await chunkedOpen();
    client.serverSends(EVENTS.OPS_APPLIED, {
      ops: [{ kind: "update", id: idOf(3), patch: { x: 333 }, rev: 2 }], // element 3 is still on its way
    });
    client.serverSends(EVENTS.OPS_APPLIED, { ops: [{ kind: "create", ...note(8), rev: 1 }] });
    expect(store.has(idOf(8))).toBe(false);

    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 1, [3], true));
    expect(store.get(idOf(3)).data.x).toBe(333);
    expect(store.has(idOf(8))).toBe(true);
  });

  it("skips a waiting create whose element turns out to be in a later chunk", async () => {
    const { store, client, sync } = await chunkedOpen();
    store.apply([createOp(3)]); // we drew element 3 earlier; it was saved but we never heard back
    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 1, [3], true));
    await vi.advanceTimersByTimeAsync(100);
    expect(client.batches).toHaveLength(0);
    expect(sync.queue.size).toBe(0);
  });

  it("ignores chunks that belong to an older load", async () => {
    const { store, client } = await chunkedOpen();
    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(6, 1, [50, 51], true)); // wrong load
    expect(store.size).toBe(2);
    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 1, [3], true));
    expect(store.size).toBe(3);
    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 2, [60], true)); // after completion
    expect(store.size).toBe(3);
  });

  it("takes your role from the first reply", async () => {
    const { client, calls } = await chunkedOpen({ role: "viewer" });
    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 1, [3], true));
    expect(calls.role).toEqual(["viewer"]);
  });

  it("starts over when the connection drops half-way", async () => {
    const { store, client, lastReport } = await chunkedOpen();
    client.drop();
    client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, 1, [3], true)); // late, from the dead load
    expect(store.size).toBe(2);
    expect(lastReport("phase")).not.toBe("ready");

    client.joinReply = { ok: true, role: "editor", elements: [withRev(note(1))] };
    client.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.size).toBe(1);
    expect(lastReport("phase")).toBe("ready");
  });

  it("asks for the board again when the chunks stop arriving", async () => {
    const { client } = await chunkedOpen();
    expect(client.joins).toBe(1);
    await vi.advanceTimersByTimeAsync(21_000);
    expect(client.joins).toBe(2);
  });

  it("does not ask again while chunks keep arriving", async () => {
    const { client } = await chunkedOpen();
    for (let seq = 1; seq <= 3; seq += 1) {
      await vi.advanceTimersByTimeAsync(15_000);
      client.serverSends(EVENTS.BOARD_SNAPSHOT_CHUNK, chunkOf(7, seq, [10 + seq], false));
    }
    expect(client.joins).toBe(1);
  });
});

describe("undo and redo through the sync layer (M11)", () => {
  function withHistory(ctx) {
    return new History({ store: ctx.store, enabled: true });
  }

  it("sends an undo to the server as an ordinary change, and a redo too", async () => {
    const ctx = await setup();
    const history = withHistory(ctx);
    ctx.store.apply([createOp(1)]);
    expect(ctx.client.batches).toHaveLength(1); // the original create

    history.undo();
    await vi.advanceTimersByTimeAsync(60);
    expect(ctx.client.batches.at(-1).ops.map((op) => [op.kind, op.id])).toEqual([
      ["delete", idOf(1)],
    ]);

    history.redo();
    await vi.advanceTimersByTimeAsync(60);
    expect(ctx.client.batches.at(-1).ops.map((op) => [op.kind, op.id])).toEqual([
      ["create", idOf(1)],
    ]);
  });

  it("queues an undo done while offline and sends it after reconnecting", async () => {
    const ctx = await setup();
    const history = withHistory(ctx);
    ctx.store.apply([createOp(1)]);
    ctx.client.batches[0].resolve(okReply(ctx.client.batches[0]));
    await vi.advanceTimersByTimeAsync(0);

    ctx.client.drop();
    history.undo(); // offline
    expect(ctx.store.size).toBe(0);
    expect(ctx.client.batches).toHaveLength(1);

    ctx.client.joinReply = { ok: true, role: "editor", elements: [withRev(note(1))] };
    ctx.client.connect();
    await vi.advanceTimersByTimeAsync(100);
    expect(ctx.client.batches.at(-1).ops.map((op) => op.kind)).toEqual(["delete"]);
  });

  it("does not turn waiting changes shown again after a reconnect into undo steps", async () => {
    const ctx = await setup();
    const history = withHistory(ctx);
    ctx.client.drop();
    ctx.store.apply([createOp(1)]); // one real step, made offline
    expect(history.undoStack).toHaveLength(1);

    ctx.client.connect(); // the board is loaded afresh and the waiting change shown again on top
    await vi.advanceTimersByTimeAsync(100);
    expect(ctx.store.has(idOf(1))).toBe(true);
    expect(history.undoStack).toHaveLength(1); // still just the one
  });

  it("keeps history across a resync (the board is reloaded) but survives the reload gracefully", async () => {
    const ctx = await setup({ elements: [note(1, { x: 5 })] });
    const history = withHistory(ctx);
    ctx.store.apply([{ kind: "update", id: idOf(1), patch: { x: 50 } }]);
    ctx.client.joinReply = { ok: true, role: "editor", elements: [] }; // someone deleted it meanwhile
    ctx.client.serverSends(EVENTS.BOARD_RESYNC, {});
    await vi.advanceTimersByTimeAsync(300);

    expect(ctx.store.size).toBe(0);
    expect(history.undo()).toBe(false); // nothing to undo on a deleted element: skipped, no crash
    expect(history.canUndo).toBe(false);
  });
});

describe("news about other people's changes (for screen-reader announcements, M13)", () => {
  it("tells onRemote who changed what, once, for live changes", async () => {
    const heard = [];
    const { client } = await setup({ onRemote: (news) => heard.push(news) });
    client.serverSends(EVENTS.OPS_APPLIED, {
      by: "u2",
      ops: [{ kind: "create", ...note(1), rev: 1 }],
    });
    expect(heard).toHaveLength(1);
    expect(heard[0].by).toBe("u2");
    expect(heard[0].ops[0]).toMatchObject({ kind: "create", id: idOf(1) });
  });

  it("does not announce news it already has (an older revision)", async () => {
    const heard = [];
    const { client } = await setup({
      elements: [note(1, { x: 10 })],
      onRemote: (news) => heard.push(news),
    });
    client.serverSends(EVENTS.OPS_APPLIED, {
      by: "u2",
      ops: [{ kind: "update", id: idOf(1), patch: { x: 5 }, rev: 1 }],
    });
    expect(heard).toEqual([]);
  });

  it("stays silent about changes that were held back while the board was loading", async () => {
    const heard = [];
    const ctx = await setup({ onRemote: (news) => heard.push(news) });
    ctx.client.drop();
    let release;
    ctx.client.joinBoard = () =>
      new Promise(
        (resolve) => (release = () => resolve({ ok: true, role: "editor", elements: [] })),
      );
    ctx.client.connect();
    await vi.advanceTimersByTimeAsync(0);

    ctx.client.serverSends(EVENTS.OPS_APPLIED, {
      by: "u2",
      ops: [{ kind: "create", ...note(7), rev: 1 }],
    });
    release();
    await vi.advanceTimersByTimeAsync(0);

    expect(ctx.store.has(idOf(7))).toBe(true); // applied...
    expect(heard).toEqual([]); // ...but it is not news
  });
});
