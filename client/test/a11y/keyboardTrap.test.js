import { afterEach, describe, expect, it, vi } from "vitest";
import { idOf, makeBoard, rectElement, noteElementFor } from "../canvas/helpers.js";

let board;
afterEach(() => board?.controller.destroy());

const items = () => [
  { ...rectElement(1), z: 1 },
  { ...noteElementFor(2), z: 2 },
  { ...rectElement(3), z: 3 },
];

describe("a keyboard user can always leave the board (WCAG 2.1.2)", () => {
  it("Esc then Tab lets focus leave at once, however many elements there are", () => {
    board = makeBoard({ elements: items() });
    board.press("Tab"); // selects the first element
    board.press("Escape");
    const out = board.press("Tab");
    expect(out.preventDefault).not.toHaveBeenCalled(); // the browser moves focus on
  });

  it("Esc then Shift+Tab leaves backwards, and the Shift key press in between does not cancel it", () => {
    board = makeBoard({ elements: items() });
    board.press("Escape");
    board.press("Shift", { shiftKey: true }); // the key press that comes before Shift+Tab
    const out = board.press("Tab", { shiftKey: true });
    expect(out.preventDefault).not.toHaveBeenCalled();
  });

  it("goes back to walking through the elements after any other key", () => {
    board = makeBoard({ elements: items() });
    board.press("Escape");
    board.press("v"); // some other key
    const out = board.press("Tab");
    expect(out.preventDefault).toHaveBeenCalled();
    expect(board.ui().selection).toEqual([idOf(1)]);
  });

  it("only lets the one Tab through, then cycles again", () => {
    board = makeBoard({ elements: items() });
    board.press("Escape");
    board.press("Tab"); // leaves
    const next = board.press("Tab"); // (focus came back to the board)
    expect(next.preventDefault).toHaveBeenCalled();
  });
});

describe("focus returns to the board when the text box closes", () => {
  const stubDocument = (active) => {
    const previous = globalThis.document;
    globalThis.document = { body: { tag: "body" }, activeElement: active };
    return () => (globalThis.document = previous);
  };

  it("focuses the board if focus was lost", async () => {
    vi.useFakeTimers();
    const restore = stubDocument(null);
    board = makeBoard();
    board.controller.container.focus = vi.fn();
    board
      .ui()
      .openTextEdit({ id: null, x: 0, y: 0, text: "", fontSize: 24, color: "#F1F5F9", w: null });
    board.ui().closeTextEdit();
    document.activeElement = document.body; // what the browser does when the text box disappears
    await vi.advanceTimersByTimeAsync(5);
    expect(board.controller.container.focus).toHaveBeenCalled();
    restore();
    vi.useRealTimers();
  });

  it("does not take focus from something the person moved to", async () => {
    vi.useFakeTimers();
    const restore = stubDocument({ tag: "a button the person chose" });
    board = makeBoard();
    board.controller.container.focus = vi.fn();
    board
      .ui()
      .openTextEdit({ id: null, x: 0, y: 0, text: "", fontSize: 24, color: "#F1F5F9", w: null });
    board.ui().closeTextEdit();
    await vi.advanceTimersByTimeAsync(5);
    expect(board.controller.container.focus).not.toHaveBeenCalled();
    restore();
    vi.useRealTimers();
  });
});

describe("keys pressed on the buttons inside the board belong to those buttons", () => {
  // The zoom buttons and the note colour dots live inside the board's container. A key that
  // bubbles up from one of them must not be treated as a board shortcut.
  const onButton = { tagName: "BUTTON", isContentEditable: false };

  it("lets Tab move on from a zoom button instead of cycling the selection", () => {
    board = makeBoard({ elements: items() });
    const event = board.press("Tab", { target: onButton });
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(board.ui().selection).toEqual([]);
  });

  it("does not switch tools, nudge, delete or undo for keys that come from a button", () => {
    board = makeBoard({ elements: items() });
    board.ui().setSelection([idOf(1)]);
    board.tool("select");
    const before = board.store.list().map((e) => e.data.x);

    for (const extra of [
      { key: "n" },
      { key: "ArrowRight" },
      { key: "Delete" },
      { key: "z", ctrlKey: true },
      { key: "Enter" },
    ]) {
      const event = board.press(extra.key, { ...extra, target: onButton });
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect(board.ui().activeTool).toBe("select");
    expect(board.store.list().map((e) => e.data.x)).toEqual(before);
    expect(board.store.size).toBe(3);
    expect(board.ui().textEdit).toBeNull();
  });

  it("still handles the same keys when the board itself has focus", () => {
    board = makeBoard({ elements: items() });
    board.press("n");
    expect(board.ui().activeTool).toBe("note");
  });
});
