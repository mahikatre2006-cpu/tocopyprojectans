import { NOTE_COLORS } from "@boardly/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commitEdit, editorFor, isEditable } from "../../src/features/canvas/tools/editing.js";
import { commitNoteEdit, noteEditFor } from "../../src/features/canvas/tools/NoteTool.js";
import { ElementStore } from "../../src/features/canvas/ElementStore.js";
import {
  kindOfElement,
  styleOfElement,
  stylePatchFor,
  visibleStyleFields,
} from "../../src/features/canvas/styleMapping.js";
import { TOOL_BY_KEY } from "../../src/features/canvas/tools/toolInfo.js";
import { DEFAULT_STYLE } from "../../src/features/canvas/palette.js";
import { idOf, makeBoard, noteElementFor, rectElement, textElement } from "./helpers.js";

let board;
afterEach(() => {
  board?.controller.destroy();
  board = undefined;
  vi.useRealTimers();
});

describe("the note tool", () => {
  it("is picked with N and starts with the mint colour", () => {
    expect(TOOL_BY_KEY.n.id).toBe("note");
    expect(DEFAULT_STYLE.noteColor).toBe("#A8EFCF");
    board = makeBoard();
    board.press("n");
    expect(board.ui().activeTool).toBe("note");
  });

  it("a click opens the box for a 200 x 200 note centred on the pointer, but stores nothing yet", () => {
    board = makeBoard();
    board.tool("note");
    board.drag([{ x: 300, y: 200 }]);

    expect(board.ui().textEdit).toMatchObject({
      kind: "note",
      id: null,
      x: 200,
      y: 100,
      w: 200,
      h: 200,
      text: "",
      color: "#A8EFCF",
      fontSize: 18,
    });
    expect(board.store.size).toBe(0);
  });

  it("uses the chosen note colour", () => {
    board = makeBoard();
    board.controller.applyStyle({ noteColor: "#F783AC" });
    board.tool("note");
    board.drag([{ x: 0, y: 0 }]);
    expect(board.ui().textEdit.color).toBe("#F783AC");
  });

  it("a drag does not place a note", () => {
    board = makeBoard();
    board.tool("note");
    board.drag([
      { x: 0, y: 0 },
      { x: 90, y: 90 },
    ]);
    expect(board.ui().textEdit).toBeNull();
  });

  it("clicking an existing note edits it instead of placing another", () => {
    board = makeBoard({ elements: [noteElementFor(1, { text: "Idea" })] });
    board.tool("note");
    board.drag([{ x: 100, y: 100 }]);
    expect(board.ui().textEdit).toMatchObject({ kind: "note", id: idOf(1), text: "Idea" });
  });

  it("Enter places a note in the middle of the screen", () => {
    board = makeBoard(); // the screen is 1000 x 600 with the board's origin in the middle
    board.tool("note");
    const event = board.press("Enter");
    expect(board.ui().textEdit).toMatchObject({ kind: "note", x: -100, y: -100 });
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("a click that only closes the text box does not also place a note", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    board = makeBoard();
    board.tool("note");
    board.drag([{ x: 0, y: 0 }]);
    board.ui().closeTextEdit(); // pressing the board makes the box lose focus, which closes it...
    board.drag([{ x: 300, y: 300 }]); // ...and this is that same press
    expect(board.ui().textEdit).toBeNull();

    vi.setSystemTime(Date.now() + 1000); // a later, separate click works as usual
    board.drag([{ x: 300, y: 300 }]);
    expect(board.ui().textEdit).not.toBeNull();
  });

  it("the same goes for the text tool", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    board = makeBoard();
    board.tool("text");
    board.drag([{ x: 0, y: 0 }]);
    board.ui().closeTextEdit();
    board.drag([{ x: 300, y: 300 }]);
    expect(board.ui().textEdit).toBeNull();
  });

  it("viewers cannot use it", () => {
    board = makeBoard({ canEdit: false });
    board.press("n");
    expect(board.ui().activeTool).toBe("hand");
    board.controller.activate("note"); // even if forced
    board.drag([{ x: 0, y: 0 }]);
    board.press("Enter");
    expect(board.ui().textEdit).toBeNull();
  });
});

describe("saving a note (commitNoteEdit)", () => {
  const fresh = {
    kind: "note",
    id: null,
    x: 10,
    y: 20,
    w: 200,
    h: 200,
    text: "",
    color: "#FFE066",
    fontSize: 18,
  };

  it("creates a new note with what was typed, on top of everything", () => {
    const store = new ElementStore([rectElement(5)]);
    const applied = commitNoteEdit(store, fresh, "Buy milk");
    expect(applied).toHaveLength(1);
    const note = store.list().find((element) => element.type === "note");
    expect(note.data).toEqual({
      x: 10,
      y: 20,
      w: 200,
      h: 200,
      text: "Buy milk",
      color: "#FFE066",
      fontSize: 18,
    });
    expect(note.z).toBe(6);
  });

  it("keeps an empty note when the box is closed by clicking away or Ctrl+Enter", () => {
    const store = new ElementStore();
    commitNoteEdit(store, fresh, "   ");
    expect(store.size).toBe(1);
    expect(store.list()[0].data.text).toBe("");
  });

  it("drops a new note that is left empty with Esc, but keeps one that has text", () => {
    const store = new ElementStore();
    expect(commitNoteEdit(store, fresh, "  ", { escaped: true })).toEqual([]);
    expect(store.size).toBe(0);
    commitNoteEdit(store, fresh, "typed", { escaped: true });
    expect(store.size).toBe(1);
  });

  it("removes trailing blank space and keeps at most 1 000 characters", () => {
    const store = new ElementStore();
    commitNoteEdit(store, fresh, `${"a".repeat(1200)}   \n`);
    expect(store.list()[0].data.text).toHaveLength(1000);
  });

  it("changes only the text of an existing note", () => {
    const store = new ElementStore([noteElementFor(1, { text: "Old", x: 40 })]);
    const applied = commitNoteEdit(store, noteEditFor(store.get(idOf(1))), "New");
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({ kind: "update", patch: { text: "New" } });
    expect(store.get(idOf(1)).data).toMatchObject({ text: "New", x: 40 });
    expect(store.get(idOf(1)).z).toBe(1); // editing does not bring a note to the front
  });

  it("does nothing when the text did not change", () => {
    const store = new ElementStore([noteElementFor(1, { text: "Same" })]);
    expect(commitNoteEdit(store, noteEditFor(store.get(idOf(1))), "Same")).toEqual([]);
  });

  it("emptying an existing note keeps the note", () => {
    const store = new ElementStore([noteElementFor(1, { text: "Something" })]);
    commitNoteEdit(store, noteEditFor(store.get(idOf(1))), "");
    expect(store.get(idOf(1)).data.text).toBe("");
  });

  it("does nothing when the note was deleted while it was being edited", () => {
    const store = new ElementStore([noteElementFor(1, { text: "Gone" })]);
    const edit = noteEditFor(store.get(idOf(1)));
    store.apply([{ kind: "delete", id: idOf(1) }]);
    expect(commitNoteEdit(store, edit, "typed after")).toEqual([]);
    expect(store.size).toBe(0);
  });
});

describe("text and notes share one editor", () => {
  it("picks the right description and the right saving rule", () => {
    const note = noteElementFor(1);
    const text = textElement(2);
    expect(isEditable(note)).toBe(true);
    expect(isEditable(text)).toBe(true);
    expect(isEditable(rectElement(3))).toBe(false);
    expect(editorFor(note).kind).toBe("note");
    expect(editorFor(text).kind).toBeUndefined();

    const store = new ElementStore([note, text]);
    commitEdit(store, editorFor(note), "x");
    commitEdit(store, editorFor(text), ""); // empty text is removed, an empty note is not
    expect(store.get(idOf(1)).data.text).toBe("x");
    expect(store.has(idOf(2))).toBe(false);
  });
});

describe("working with notes in the Select tool", () => {
  it("double-click opens the editor", () => {
    board = makeBoard({ elements: [noteElementFor(1, { text: "Hi" })] });
    board.tool("select");
    board.drag([{ x: 100, y: 100 }]);
    board.drag([{ x: 100, y: 100 }]);
    expect(board.ui().textEdit).toMatchObject({ kind: "note", id: idOf(1), text: "Hi" });
  });

  it("Enter opens the editor for a selected note or text, and does nothing for other things", () => {
    board = makeBoard({
      elements: [noteElementFor(1), rectElement(2, { x: 400, y: 0, fill: "#FFE066" })],
    });
    board.tool("select");

    board.drag([{ x: 100, y: 100 }]);
    board.press("Enter");
    expect(board.ui().textEdit).toMatchObject({ kind: "note", id: idOf(1) });

    board.ui().closeTextEdit();
    board.drag([{ x: 450, y: 30 }]);
    const event = board.press("Enter");
    expect(board.ui().textEdit).toBeNull();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("dragging moves the note, changes only x and y, and keeps its place in the stack", () => {
    board = makeBoard({ elements: [noteElementFor(1, { x: 0, y: 0 })] });
    board.tool("select");
    board.drag([
      { x: 100, y: 100 },
      { x: 150, y: 140 },
      { x: 180, y: 170 },
    ]);
    const note = board.store.get(idOf(1));
    expect(note.data).toMatchObject({ x: 80, y: 70, w: 200, h: 200, text: "Idea" });
    expect(note.z).toBe(1);
  });

  it("a note cannot be resized below 120 or above 600", () => {
    board = makeBoard({ elements: [noteElementFor(1, { x: 0, y: 0 })] });
    board.tool("select");
    board.drag([{ x: 100, y: 100 }]); // select it
    board.drag([
      { x: 200, y: 200 }, // the bottom-right handle
      { x: 50, y: 50 },
    ]);
    expect(board.store.get(idOf(1)).data).toMatchObject({ w: 120, h: 120 });

    board.drag([
      { x: 120, y: 120 },
      { x: 5000, y: 5000 },
    ]);
    expect(board.store.get(idOf(1)).data).toMatchObject({ w: 600, h: 600 });
  });
});

describe("note colours", () => {
  it("the style panel shows the note colour (and the text size only for an existing note)", () => {
    expect(visibleStyleFields("note", true)).toMatchObject({
      noteColor: true,
      color: false,
      fontSize: false,
    });
    expect(visibleStyleFields("note", false)).toMatchObject({ noteColor: true, fontSize: true });
    expect(visibleStyleFields("text")).toMatchObject({ color: true, noteColor: false });
    expect(visibleStyleFields("rect").noteColor).toBe(false);
  });

  it("reads a note's style in the panel's own words", () => {
    const note = noteElementFor(1, { color: "#B197FC", fontSize: 24 });
    expect(kindOfElement(note)).toBe("note");
    expect(styleOfElement(note)).toEqual({ noteColor: "#B197FC", fontSize: 24 });
  });

  it("a note takes a note colour, never an ink colour", () => {
    const note = noteElementFor(1);
    expect(stylePatchFor(note, { noteColor: "#FFC4A6" })).toEqual({ color: "#FFC4A6" });
    expect(stylePatchFor(note, { color: "#FF6B6B" })).toBeNull();
    expect(stylePatchFor(rectElement(2), { noteColor: "#FFC4A6" })).toBeNull();
    expect(stylePatchFor(textElement(3), { noteColor: "#FFC4A6" })).toBeNull();
  });

  it("changes the colour of a selected note and leaves the defaults alone", () => {
    board = makeBoard({ elements: [noteElementFor(1)] });
    board.tool("select");
    board.drag([{ x: 100, y: 100 }]);
    board.controller.applyStyle({ noteColor: "#13A8FF" });
    expect(board.store.get(idOf(1)).data.color).toBe("#13A8FF");
    expect(board.ui().style.noteColor).toBe("#A8EFCF");
  });

  it("an ink colour change leaves a selected note alone", () => {
    board = makeBoard({ elements: [noteElementFor(1)] });
    board.tool("select");
    board.drag([{ x: 100, y: 100 }]);
    const version = board.store.version;
    board.controller.applyStyle({ color: "#FF6B6B" });
    expect(board.store.version).toBe(version);
  });

  it("the store refuses a colour that is not one of the seven", () => {
    const store = new ElementStore([noteElementFor(1)]);
    const { rejected } = store.apply([
      { kind: "update", id: idOf(1), patch: { color: "#FF0000" } },
    ]);
    expect(rejected).toHaveLength(1);
    expect(store.get(idOf(1)).data.color).toBe("#A8EFCF");

    for (const color of NOTE_COLORS) {
      expect(
        store.apply([{ kind: "update", id: idOf(1), patch: { color } }]).rejected,
      ).toHaveLength(0);
    }
  });
});
