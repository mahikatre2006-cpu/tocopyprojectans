import { afterEach, describe, expect, it, vi } from "vitest";
import { ElementStore } from "../../src/features/canvas/ElementStore.js";
import { idOf, makeBoard, noteElementFor, rectElement } from "../canvas/helpers.js";

const spyBroadcast = () => ({
  strokeProgress: vi.fn(),
  elementPreview: vi.fn(),
  elementPreviewEnd: vi.fn(),
});

let board;
afterEach(() => board?.controller.destroy());

describe("pen: showing the stroke to others", () => {
  it("shares the growing stroke under the id it will be saved with, then marks the end", () => {
    const broadcast = spyBroadcast();
    board = makeBoard({ broadcast });
    board.tool("pen");
    board.drag([
      { x: 0, y: 0 },
      { x: 50, y: 20 },
      { x: 100, y: 0 },
    ]);

    const calls = broadcast.strokeProgress.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(3);
    const ids = new Set(calls.map(([id]) => id));
    expect(ids.size).toBe(1);
    expect(board.store.list()[0].id).toBe([...ids][0]);

    const [, style] = calls[0];
    expect(style).toEqual({ color: expect.any(String), width: expect.any(Number), opacity: 1 });
    expect(calls.at(-1)[3]).toEqual({ end: true });
    expect(calls.slice(0, -1).every((call) => call[3]?.end !== true)).toBe(true);
  });

  it("tells the others when the stroke is abandoned (second finger, tool switch)", () => {
    const broadcast = spyBroadcast();
    board = makeBoard({ broadcast });
    board.tool("pen");
    board.pointer("down", { x: 0, y: 0 });
    board.pointer("move", { x: 40, y: 40 });
    board.pointer("cancel", { x: 40, y: 40 });

    expect(broadcast.strokeProgress.mock.calls.at(-1)[3]).toEqual({ cancel: true });
    expect(board.store.size).toBe(0);
  });
});

describe("select: showing a drag to others", () => {
  it("shares the element's new position while dragging and says when the drag is over", () => {
    const broadcast = spyBroadcast();
    board = makeBoard({ broadcast, elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([
      { x: 50, y: 30 },
      { x: 70, y: 40 },
      { x: 90, y: 50 },
    ]);

    expect(broadcast.elementPreview).toHaveBeenCalledWith(idOf(1), { x: 20, y: 10 });
    expect(broadcast.elementPreviewEnd).toHaveBeenCalledTimes(1);
    expect(broadcast.elementPreviewEnd.mock.calls[0][0]).toBeUndefined(); // committed, no restore
  });

  it("sends the original position back when the drag is cancelled", () => {
    const broadcast = spyBroadcast();
    board = makeBoard({ broadcast, elements: [rectElement(1, { x: 5, y: 6, fill: "#FFE066" })] });
    board.tool("select");
    board.pointer("down", { x: 50, y: 30 });
    board.pointer("move", { x: 90, y: 90 });
    board.pointer("cancel", { x: 90, y: 90 });

    expect(broadcast.elementPreviewEnd).toHaveBeenCalledWith({
      id: idOf(1),
      patch: { x: 5, y: 6 },
    });
  });

  it("shares nothing for a plain click", () => {
    const broadcast = spyBroadcast();
    board = makeBoard({ broadcast, elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    expect(broadcast.elementPreview).not.toHaveBeenCalled();
  });
});

describe("ElementStore.applyRemote", () => {
  const note = (n, overrides = {}) => noteElementFor(n, overrides);
  const created = (element) => ({ kind: "create", ...element });

  it("applies other people's changes and marks them as coming from elsewhere", () => {
    const store = new ElementStore();
    const seen = [];
    store.subscribe((change) => seen.push(change));

    const { missing } = store.applyRemote([created(note(1))]);
    expect(missing).toEqual([]);
    expect(store.size).toBe(1);
    expect(seen[0]).toMatchObject({ origin: "remote", reset: false });
    expect(seen[0].upserted[0].id).toBe(idOf(1));
  });

  it("marks local changes as local, and lists the applied ops", () => {
    const store = new ElementStore();
    const seen = [];
    store.subscribe((change) => seen.push(change));
    store.apply([created(note(1))]);
    expect(seen[0].origin).toBe("local");
    expect(seen[0].ops).toHaveLength(1);
  });

  it("replaces an element that already exists instead of refusing", () => {
    const store = new ElementStore([note(1, { text: "old" })]);
    store.applyRemote([created(note(1, { text: "new" }))]);
    expect(store.get(idOf(1)).data.text).toBe("new");
  });

  it("merges an update and handles deleting something already gone", () => {
    const store = new ElementStore([note(1, { x: 1, y: 2 })]);
    store.applyRemote([
      { kind: "update", id: idOf(1), patch: { x: 9 } },
      { kind: "delete", id: idOf(7) },
    ]);
    expect(store.get(idOf(1)).data).toMatchObject({ x: 9, y: 2 });
  });

  it("reports updates for elements it does not have, without failing the rest", () => {
    const store = new ElementStore();
    const { missing } = store.applyRemote([
      { kind: "update", id: idOf(3), patch: { x: 1 } },
      created(note(2)),
    ]);
    expect(missing).toEqual([idOf(3)]);
    expect(store.has(idOf(2))).toBe(true);
  });

  it("ignores malformed operations", () => {
    const store = new ElementStore();
    store.applyRemote([{ kind: "create", id: "x" }, { kind: "explode" }, null]);
    expect(store.size).toBe(0);
  });

  it("does not notify when nothing changed", () => {
    const store = new ElementStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.applyRemote([{ kind: "delete", id: idOf(1) }]);
    expect(listener).not.toHaveBeenCalled();
  });

  it("marks a whole-board reload as a reset from elsewhere", () => {
    const store = new ElementStore();
    const seen = [];
    store.subscribe((change) => seen.push(change));
    store.replaceAll([note(1)]);
    expect(seen[0]).toMatchObject({ reset: true, origin: "remote" });
  });
});
