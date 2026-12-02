import { afterEach, describe, expect, it } from "vitest";
import { MAX_ELEMENTS_PER_BOARD, UNDO_DEPTH } from "@boardly/shared";
import { ElementStore } from "../../src/features/canvas/ElementStore.js";
import { History, PARTIAL_UNDO_NOTICE } from "../../src/features/canvas/history/History.js";
import { describeStep } from "../../src/features/canvas/history/describe.js";
import { commitNoteEdit } from "../../src/features/canvas/tools/NoteTool.js";
import { commitTextEdit } from "../../src/features/canvas/tools/TextTool.js";
import {
  idOf,
  makeBoard,
  noteElementFor,
  rectElement,
  strokeElement,
  textElement,
} from "../canvas/helpers.js";

let board;
afterEach(() => board?.controller.destroy());

const ctrl = { ctrlKey: true };
const strokeCount = (store) => store.list().filter((e) => e.type === "stroke").length;

/** A plain store with a history, for tests that do not need the tools. */
function plain({ elements = [], enabled = true } = {}) {
  const store = new ElementStore(elements);
  const labels = [];
  const notices = [];
  const history = new History({
    store,
    enabled,
    publish: (value) => labels.push(value),
    notify: (notice) => notices.push(notice),
  });
  return { store, history, labels, notices, lastLabels: () => labels.at(-1) };
}

const create = (n, overrides) => ({ kind: "create", ...noteElementFor(n, overrides) });

describe("what the store reports for undoing (inverse operations)", () => {
  function inverseOf(store, ops) {
    let change;
    store.subscribe((c) => (change = c));
    store.apply(ops);
    return change.inverse;
  }

  it("undoes a create with a delete", () => {
    expect(inverseOf(new ElementStore(), [create(1)])).toEqual([{ kind: "delete", id: idOf(1) }]);
  });

  it("undoes a delete with a create of the WHOLE element: same id, same stacking place", () => {
    const original = noteElementFor(1, { text: "keep me" });
    original.z = 7;
    const inverse = inverseOf(new ElementStore([original]), [{ kind: "delete", id: idOf(1) }]);
    expect(inverse).toEqual([{ kind: "create", ...original }]);
  });

  it("undoes an update with the previous values of exactly the fields it changed", () => {
    const store = new ElementStore([noteElementFor(1, { x: 5, y: 6, text: "old" })]);
    const inverse = inverseOf(store, [
      { kind: "update", id: idOf(1), patch: { x: 50, text: "new", z: 99 } },
    ]);
    expect(inverse).toEqual([{ kind: "update", id: idOf(1), patch: { x: 5, text: "old", z: 1 } }]);
  });

  it("lists the inverses in reverse order, so a batch is undone last-to-first", () => {
    const store = new ElementStore();
    const inverse = inverseOf(store, [
      create(1),
      { kind: "update", id: idOf(1), patch: { x: 9 } },
      { kind: "delete", id: idOf(1) },
    ]);
    expect(inverse.map((op) => op.kind)).toEqual(["create", "update", "delete"]);
  });

  it("leaves out operations that were refused", () => {
    const store = new ElementStore([noteElementFor(1)]);
    const inverse = inverseOf(store, [
      { kind: "delete", id: idOf(9) }, // no such element
      { kind: "update", id: idOf(1), patch: { x: 3 } },
    ]);
    expect(inverse).toHaveLength(1);
    expect(inverse[0].id).toBe(idOf(1));
  });

  it("marks changes as tracked unless told otherwise; remote changes have no origin 'local'", () => {
    const store = new ElementStore();
    const seen = [];
    store.subscribe((c) => seen.push(c));
    store.apply([create(1)]);
    store.apply([create(2)], { track: false });
    store.applyRemote([{ kind: "create", ...noteElementFor(3) }]);
    expect(seen.map((c) => [c.origin, c.track])).toEqual([
      ["local", true],
      ["local", false],
      ["remote", undefined],
    ]);
  });
});

describe("undo and redo with the drawing tools", () => {
  it("AC-09: draw 3 strokes, undo twice, redo once: exactly 2 strokes", () => {
    board = makeBoard();
    board.tool("pen");
    for (const y of [0, 50, 100]) {
      board.drag([
        { x: 0, y },
        { x: 60, y: y + 20 },
        { x: 120, y },
      ]);
    }
    expect(strokeCount(board.store)).toBe(3);

    board.press("z", ctrl);
    board.press("z", ctrl);
    expect(strokeCount(board.store)).toBe(1);
    board.press("z", { ctrlKey: true, shiftKey: true });
    expect(strokeCount(board.store)).toBe(2);
  });

  it("redo brings back the very same stroke (same id and data)", () => {
    board = makeBoard();
    board.tool("pen");
    board.drag([
      { x: 0, y: 0 },
      { x: 50, y: 30 },
      { x: 100, y: 0 },
    ]);
    const [original] = board.store.list();
    board.history.undo();
    expect(board.store.size).toBe(0);
    board.history.redo();
    expect(board.store.list()).toEqual([original]);
  });

  it("undoes a move and redoes it", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([
      { x: 50, y: 30 },
      { x: 70, y: 50 },
      { x: 90, y: 80 },
    ]);
    expect(board.store.get(idOf(1)).data).toMatchObject({ x: 40, y: 50 });

    board.history.undo();
    expect(board.store.get(idOf(1)).data).toMatchObject({ x: 0, y: 0 });
    board.history.redo();
    expect(board.store.get(idOf(1)).data).toMatchObject({ x: 40, y: 50 });
  });

  it("undoes Delete, restoring the element exactly (including its place in the stacking order)", () => {
    board = makeBoard({
      elements: [rectElement(1, { fill: "#FFE066" }), rectElement(2, { fill: "#FF6B6B" })],
    });
    const before = structuredClone(board.store.list());
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]); // selects the top one (2)
    board.press("Delete");
    expect(board.store.size).toBe(1);

    board.history.undo();
    expect(board.store.list()).toEqual(before);
  });

  it("treats one eraser sweep over several elements as ONE step", () => {
    board = makeBoard({
      elements: [
        strokeElement(1, { points: [0, 0, 100, 0] }),
        strokeElement(2, { points: [0, 0, 100, 0], x: 0, y: 40 }),
        strokeElement(3, { points: [0, 0, 100, 0], x: 0, y: 80 }),
      ],
    });
    board.tool("eraser");
    board.drag([
      { x: 50, y: -5 },
      { x: 50, y: 40 },
      { x: 50, y: 85 },
    ]);
    expect(board.store.size).toBe(0);
    expect(board.history.undoStack).toHaveLength(1);

    board.history.undo();
    expect(board.store.size).toBe(3);
  });

  it("treats a colour change on a whole selection as one step", () => {
    board = makeBoard({
      elements: [rectElement(1, { fill: "#FFE066" }), rectElement(2, { x: 300, fill: "#FF6B6B" })],
    });
    board.ui().setSelection([idOf(1), idOf(2)]);
    board.controller.applyStyle({ color: "#B197FC" });
    expect(board.store.get(idOf(2)).data.stroke).toBe("#B197FC");
    expect(board.history.undoStack).toHaveLength(1);

    board.history.undo();
    expect(board.store.get(idOf(1)).data.stroke).toBe("#13A8FF");
    expect(board.store.get(idOf(2)).data.stroke).toBe("#13A8FF");
  });

  it("makes a new action end the redo chain", () => {
    board = makeBoard();
    board.tool("pen");
    const stroke = () =>
      board.drag([
        { x: 0, y: 0 },
        { x: 50, y: 30 },
        { x: 100, y: 0 },
      ]);
    stroke();
    stroke();
    board.history.undo();
    expect(board.history.canRedo).toBe(true);
    stroke(); // a new action
    expect(board.history.canRedo).toBe(false);
    expect(board.history.redo()).toBe(false);
    expect(strokeCount(board.store)).toBe(2);
  });

  it("handles Cmd+Z, Ctrl+Y and keeps the browser from doing its own undo", () => {
    board = makeBoard();
    board.tool("pen");
    board.drag([
      { x: 0, y: 0 },
      { x: 50, y: 30 },
      { x: 100, y: 0 },
    ]);
    const undo = board.press("z", { metaKey: true });
    expect(undo.preventDefault).toHaveBeenCalled();
    expect(board.store.size).toBe(0);
    const redo = board.press("y", ctrl);
    expect(redo.preventDefault).toHaveBeenCalled();
    expect(board.store.size).toBe(1);
  });

  it("does not take a plain Z, or Ctrl+Alt+Z, as undo", () => {
    board = makeBoard();
    board.tool("pen");
    board.drag([
      { x: 0, y: 0 },
      { x: 50, y: 30 },
      { x: 100, y: 0 },
    ]);
    board.press("z");
    board.press("z", { ctrlKey: true, altKey: true });
    expect(board.store.size).toBe(1);
  });
});

describe("text and notes", () => {
  it("makes one step per edit session (not per keystroke)", () => {
    const { store, history, lastLabels } = plain({ elements: [textElement(1, { text: "Hello" })] });
    const edit = {
      id: idOf(1),
      x: 0,
      y: 0,
      text: "Hello",
      fontSize: 24,
      color: "#F1F5F9",
      w: null,
    };
    commitTextEdit(store, edit, "Hello, world");
    expect(history.undoStack).toHaveLength(1);
    expect(lastLabels().undoLabel).toBe("Edit text");

    history.undo();
    expect(store.get(idOf(1)).data.text).toBe("Hello");
  });

  it("undoes the creation of a note, and emptying a text (which deletes it)", () => {
    const { store, history } = plain();
    const fresh = {
      id: null,
      kind: "note",
      x: 5,
      y: 6,
      w: 200,
      h: 200,
      text: "",
      color: "#A8EFCF",
      fontSize: 18,
    };
    commitNoteEdit(store, fresh, "An idea");
    expect(store.size).toBe(1);
    history.undo();
    expect(store.size).toBe(0);

    const text = plain({ elements: [textElement(1, { text: "Bye" })] });
    const textEdit = {
      id: idOf(1),
      x: 0,
      y: 0,
      text: "Bye",
      fontSize: 24,
      color: "#F1F5F9",
      w: null,
    };
    commitTextEdit(text.store, textEdit, "   "); // emptied: the text is deleted
    expect(text.store.size).toBe(0);
    text.history.undo();
    expect(text.store.get(idOf(1)).data.text).toBe("Bye");
  });
});

describe("what is NOT recorded", () => {
  it("ignores changes from other people, snapshots and untracked changes", () => {
    const { store, history } = plain();
    store.applyRemote([{ kind: "create", ...noteElementFor(1) }]);
    store.replaceAll([noteElementFor(2)]);
    store.apply([create(3)], { track: false });
    expect(history.undoStack).toHaveLength(0);
    expect(history.canUndo).toBe(false);
  });

  it("never undoes somebody else's work: undo only touches your own steps", () => {
    const { store, history } = plain();
    store.apply([create(1)]); // mine
    store.applyRemote([{ kind: "create", ...noteElementFor(2) }]); // theirs
    history.undo();
    expect(store.has(idOf(1))).toBe(false);
    expect(store.has(idOf(2))).toBe(true);
    expect(history.undo()).toBe(false); // nothing more of mine
    expect(store.has(idOf(2))).toBe(true);
  });

  it("does not record the undo and redo themselves as new steps", () => {
    const { store, history } = plain();
    store.apply([create(1)]);
    history.undo();
    history.redo();
    expect(history.undoStack).toHaveLength(1);
    expect(history.redoStack).toHaveLength(0);
  });
});

describe("when somebody else has changed things meanwhile (PRD M11-05)", () => {
  it("undoing a create deletes it even if someone moved it (their move goes with it)", () => {
    const { store, history, notices } = plain();
    store.apply([create(1)]);
    store.applyRemote([{ kind: "update", id: idOf(1), patch: { x: 999 } }]);
    history.undo();
    expect(store.has(idOf(1))).toBe(false);
    expect(notices).toEqual([]);
  });

  it("skips a step whose element was deleted by someone else, drops it, and says so", () => {
    const { store, history, notices } = plain({ elements: [noteElementFor(1)] });
    store.apply([{ kind: "update", id: idOf(1), patch: { x: 50 } }]);
    store.applyRemote([{ kind: "delete", id: idOf(1) }]);

    expect(history.undo()).toBe(false);
    expect(notices).toEqual([PARTIAL_UNDO_NOTICE]);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false); // nothing happened, so there is nothing to redo
  });

  it("still undoes the parts that apply when one part cannot (partial failure)", () => {
    const { store, history, notices } = plain({
      elements: [noteElementFor(1), noteElementFor(2, { x: 300 })],
    });
    history.setEnabled(true);
    store.apply([
      { kind: "update", id: idOf(1), patch: { x: 50 } },
      { kind: "update", id: idOf(2), patch: { x: 350 } },
    ]);
    store.applyRemote([{ kind: "delete", id: idOf(1) }]); // someone deleted note 1

    expect(history.undo()).toBe(true);
    expect(store.get(idOf(2)).data.x).toBe(300); // note 2 was put back
    expect(notices).toEqual([PARTIAL_UNDO_NOTICE]);
    expect(history.canRedo).toBe(true);
  });

  it("redo after somebody changed the element simply applies your change again (last writer wins)", () => {
    const { store, history } = plain({ elements: [noteElementFor(1, { x: 0 })] });
    store.apply([{ kind: "update", id: idOf(1), patch: { x: 50 } }]);
    history.undo();
    store.applyRemote([{ kind: "update", id: idOf(1), patch: { x: 700, y: 20 } }]);
    history.redo();
    expect(store.get(idOf(1)).data).toMatchObject({ x: 50, y: 20 }); // x is yours again, y is theirs
  });

  it("leaves a field somebody else changed alone when undoing a different field", () => {
    const { store, history } = plain({ elements: [noteElementFor(1, { x: 0, y: 0 })] });
    store.apply([{ kind: "update", id: idOf(1), patch: { x: 50 } }]);
    store.applyRemote([{ kind: "update", id: idOf(1), patch: { y: 77 } }]);
    history.undo();
    expect(store.get(idOf(1)).data).toMatchObject({ x: 0, y: 77 });
  });

  it("cannot bring a deleted element back onto a full board, and says so", () => {
    const filler = Array.from({ length: MAX_ELEMENTS_PER_BOARD - 1 }, (_, i) =>
      noteElementFor(100 + i),
    );
    const { store, history, notices } = plain({ elements: [noteElementFor(1), ...filler] });
    store.apply([{ kind: "delete", id: idOf(1) }]);
    store.applyRemote([{ kind: "create", ...noteElementFor(900000) }]); // the freed place was taken

    expect(history.undo()).toBe(false);
    expect(store.has(idOf(1))).toBe(false);
    expect(notices).toEqual([PARTIAL_UNDO_NOTICE]);
  });
});

describe("limits and viewers", () => {
  it("keeps at most 100 steps and forgets the oldest", () => {
    const { store, history } = plain();
    for (let n = 1; n <= UNDO_DEPTH + 5; n += 1) store.apply([create(n)]);
    expect(history.undoStack).toHaveLength(UNDO_DEPTH);
    expect(history.undoStack[0].do[0].id).toBe(idOf(6)); // 1..5 were forgotten
    for (let i = 0; i < UNDO_DEPTH + 10; i += 1) history.undo();
    expect(store.size).toBe(5); // the five oldest creates can no longer be undone
  });

  it("gives viewers no history at all", () => {
    board = makeBoard({ canEdit: false });
    board.store.apply([create(1)]); // cannot happen through the tools, but must not be recorded
    expect(board.history.canUndo).toBe(false);
    const undo = board.press("z", ctrl);
    expect(board.store.size).toBe(1);
    expect(undo.preventDefault).toHaveBeenCalled(); // the browser still must not undo for us
  });

  it("empties the history when the person loses the right to edit, and records again when they get it back", () => {
    const { store, history, lastLabels } = plain();
    store.apply([create(1)]);
    history.setEnabled(false);
    expect(history.undoStack).toHaveLength(0);
    expect(lastLabels()).toEqual({ undoLabel: null, redoLabel: null });
    store.apply([create(2)]);
    expect(history.undoStack).toHaveLength(0);

    history.setEnabled(true);
    store.apply([create(3)]);
    expect(history.undoStack).toHaveLength(1);
  });

  it("stops listening and empties itself when destroyed", () => {
    const { store, history } = plain();
    store.apply([create(1)]);
    history.destroy();
    store.apply([create(2)]);
    expect(history.undoStack).toHaveLength(0);
  });
});

describe("what the buttons are told", () => {
  it("names the next undo and redo step, and clears the names when there is none", () => {
    const { store, history, labels, lastLabels } = plain({ elements: [noteElementFor(1)] });
    expect(labels[0]).toEqual({ undoLabel: null, redoLabel: null });

    store.apply([{ kind: "update", id: idOf(1), patch: { x: 9 } }]);
    expect(lastLabels()).toEqual({ undoLabel: "Move note", redoLabel: null });
    history.undo();
    expect(lastLabels()).toEqual({ undoLabel: null, redoLabel: "Move note" });
    history.redo();
    expect(lastLabels()).toEqual({ undoLabel: "Move note", redoLabel: null });
  });
});

describe("step names", () => {
  const names = (ops, inverse = [], typeOf = () => undefined) => describeStep(ops, inverse, typeOf);
  const note = (id) => ({ id, type: "note", data: {} });
  const shape = (id, kind) => ({ id, type: "shape", data: { kind } });

  it("names creates", () => {
    expect(names([{ kind: "create", id: "a", type: "stroke", data: {} }])).toBe("Draw stroke");
    expect(names([{ kind: "create", id: "a", type: "shape", data: { kind: "ellipse" } }])).toBe(
      "Draw ellipse",
    );
    expect(names([{ kind: "create", id: "a", type: "note", data: {} }])).toBe("Add note");
    expect(names([{ kind: "create", id: "a", type: "text", data: {} }])).toBe("Add text");
    expect(
      names([
        { kind: "create", id: "a", type: "note", data: {} },
        { kind: "create", id: "b", type: "note", data: {} },
      ]),
    ).toBe("Add 2 items");
  });

  it("names deletes from what was deleted", () => {
    const inverse = [{ kind: "create", id: "a", type: "shape", z: 1, data: { kind: "arrow" } }];
    expect(names([{ kind: "delete", id: "a" }], inverse)).toBe("Delete arrow");
    const three = ["a", "b", "c"].map((id) => ({ kind: "delete", id }));
    expect(names(three, [])).toBe("Delete 3 items");
  });

  it("names updates by what they change", () => {
    const typeOf = (id) => (id === "s" ? shape("s", "rect") : note(id));
    const update = (id, patch) => [{ kind: "update", id, patch }];
    expect(names(update("n", { x: 1, y: 2 }), [], typeOf)).toBe("Move note");
    expect(names(update("s", { w: 5, h: 5 }), [], typeOf)).toBe("Resize rectangle");
    expect(names(update("s", { x: 1, w: 5 }), [], typeOf)).toBe("Resize rectangle");
    expect(names(update("n", { text: "hi" }), [], typeOf)).toBe("Edit text note");
    expect(names(update("n", { color: "#FFFFFF" }), [], typeOf)).toBe("Change style note");
    expect(names(update("n", { z: 5 }), [], typeOf)).toBe("Reorder note");
    expect(
      names(
        [...update("a", { x: 1 }), ...update("b", { x: 1 }), ...update("c", { x: 1 })],
        [],
        typeOf,
      ),
    ).toBe("Move 3 items");
  });

  it("falls back to a general name for mixed steps", () => {
    expect(
      names([
        { kind: "create", id: "a", type: "note", data: {} },
        { kind: "delete", id: "b" },
      ]),
    ).toBe("Change 2 items");
  });

  it("copes with an empty list", () => {
    expect(names([])).toBe("Edit board");
  });

  it('says "item" when it cannot tell what the element is', () => {
    expect(names([{ kind: "update", id: "x", patch: { x: 1 } }])).toBe("Move item");
  });
});
