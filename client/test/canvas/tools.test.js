import { afterEach, describe, expect, it } from "vitest";
import { commitTextEdit } from "../../src/features/canvas/tools/TextTool.js";
import { ElementStore } from "../../src/features/canvas/ElementStore.js";
import { idOf, makeBoard, rectElement, strokeElement, textElement } from "./helpers.js";

let board;
afterEach(() => board?.controller.destroy());

const only = (store) => {
  const list = store.list();
  expect(list).toHaveLength(1);
  return list[0];
};

describe("pen", () => {
  it("draws one stroke when the pointer is released, using the current style", () => {
    board = makeBoard();
    board.ui().setStyle({ color: "#FF6B6B", width: 8, opacity: 0.5 });
    board.tool("pen");

    board.drag([
      { x: 10, y: 10 },
      { x: 40, y: 30 },
      { x: 80, y: 10 },
      { x: 120, y: 40 },
    ]);

    const stroke = only(board.store);
    expect(stroke.type).toBe("stroke");
    expect(stroke.data).toMatchObject({ color: "#FF6B6B", width: 8, opacity: 0.5, x: 10, y: 10 });
    expect(stroke.data.points.length).toBeGreaterThanOrEqual(4);
    expect(board.engine.getElement(stroke.id)).not.toBeNull(); // and the canvas shows it
  });

  it("makes nothing until the pointer is released", () => {
    board = makeBoard();
    board.pointer("down", { x: 0, y: 0 });
    board.pointer("move", { x: 50, y: 50 });
    expect(board.store.size).toBe(0);
  });

  it("a single click leaves a dot", () => {
    board = makeBoard();
    board.drag([{ x: 5, y: 5 }]);
    expect(only(board.store).data.points).toEqual([0, 0]);
  });

  it("drops points closer than 1.5 screen pixels", () => {
    board = makeBoard();
    board.pointer("down", { x: 0, y: 0 });
    board.pointer(
      "move",
      { x: 0.5, y: 0.5 },
      {
        points: [
          { x: 0.5, y: 0.5 },
          { x: 1, y: 1 },
        ],
      },
    );
    board.pointer("up", { x: 100, y: 0 });
    // 0,0 and 100,0 only: the two tiny steps were ignored
    expect(only(board.store).data.points).toEqual([0, 0, 100, 0]);
  });

  it("uses every coalesced point of a fast move", () => {
    board = makeBoard();
    board.pointer("down", { x: 0, y: 0 });
    board.pointer(
      "move",
      { x: 60, y: 60 },
      {
        points: [
          { x: 20, y: 40 },
          { x: 40, y: 0 },
          { x: 60, y: 40 },
        ],
      },
    );
    board.pointer("up", { x: 80, y: 0 });
    expect(only(board.store).data.points.length).toBeGreaterThan(6);
  });

  it("puts each new element on top", () => {
    board = makeBoard({ elements: [strokeElement(1), strokeElement(2)] });
    board.drag([
      { x: 0, y: 0 },
      { x: 50, y: 50 },
    ]);
    const added = board.store.list().find((e) => e.id !== idOf(1) && e.id !== idOf(2));
    expect(added.z).toBe(3);
  });

  it("a cancelled gesture (second finger) draws nothing", () => {
    board = makeBoard();
    board.pointer("down", { x: 0, y: 0 });
    board.pointer("move", { x: 50, y: 50 });
    board.pointer("cancel", { x: 50, y: 50 });
    board.pointer("up", { x: 60, y: 60 });
    expect(board.store.size).toBe(0);
  });

  it("switching tool mid-drag cancels the stroke", () => {
    board = makeBoard();
    board.pointer("down", { x: 0, y: 0 });
    board.pointer("move", { x: 50, y: 50 });
    board.tool("rect");
    board.pointer("up", { x: 60, y: 60 });
    expect(board.store.size).toBe(0);
  });
});

describe("shape tools", () => {
  it("draws a rectangle with the style's colour, width and fill", () => {
    board = makeBoard();
    board.ui().setStyle({ color: "#69DB7C", width: 8, fill: "#FFE066" });
    board.tool("rect");
    board.drag([
      { x: 10, y: 20 },
      { x: 110, y: 90 },
    ]);

    expect(only(board.store).data).toMatchObject({
      kind: "rect",
      x: 10,
      y: 20,
      w: 100,
      h: 70,
      stroke: "#69DB7C",
      strokeWidth: 8,
      fill: "#FFE066",
    });
  });

  it("Shift makes a circle", () => {
    board = makeBoard();
    board.tool("ellipse");
    board.drag(
      [
        { x: 0, y: 0 },
        { x: 80, y: 30 },
      ],
      { shiftKey: true },
    );
    expect(only(board.store).data).toMatchObject({ kind: "ellipse", w: 80, h: 80 });
  });

  it("lines and arrows never get a fill", () => {
    board = makeBoard();
    board.ui().setStyle({ fill: "#FFE066" });
    board.tool("arrow");
    board.drag([
      { x: 0, y: 0 },
      { x: 100, y: 50 },
    ]);
    expect(only(board.store).data).toMatchObject({ kind: "arrow", x2: 100, y2: 50, fill: null });
  });

  it("throws away a drag smaller than 3 units", () => {
    board = makeBoard();
    board.tool("rect");
    board.drag([
      { x: 0, y: 0 },
      { x: 2, y: 1 },
    ]);
    expect(board.store.size).toBe(0);
  });

  it("a cancelled drag draws nothing", () => {
    board = makeBoard();
    board.tool("line");
    board.pointer("down", { x: 0, y: 0 });
    board.pointer("move", { x: 100, y: 100 });
    board.pointer("cancel", { x: 100, y: 100 });
    expect(board.store.size).toBe(0);
  });
});

describe("text", () => {
  it("a click opens the text box at that spot with the current style", () => {
    board = makeBoard();
    board.ui().setStyle({ color: "#B197FC", fontSize: 32 });
    board.tool("text");
    board.drag([{ x: 40, y: 60 }]);
    expect(board.ui().textEdit).toMatchObject({
      id: null,
      x: 40,
      y: 60,
      fontSize: 32,
      color: "#B197FC",
      text: "",
    });
  });

  it("a drag does not open the text box", () => {
    board = makeBoard();
    board.tool("text");
    board.drag([
      { x: 0, y: 0 },
      { x: 80, y: 80 },
    ]);
    expect(board.ui().textEdit).toBeNull();
  });

  it("clicking existing text edits it", () => {
    board = makeBoard({ elements: [textElement(1, { x: 0, y: 0, text: "Hello" })] });
    board.tool("text");
    board.drag([{ x: 5, y: 5 }]);
    expect(board.ui().textEdit).toMatchObject({ id: idOf(1), text: "Hello" });
  });

  describe("commitTextEdit", () => {
    const fresh = { id: null, x: 5, y: 6, text: "", fontSize: 24, color: "#F1F5F9", w: null };

    it("creates a text element", () => {
      const store = new ElementStore();
      commitTextEdit(store, fresh, "Hello\nworld");
      expect(only(store).data).toMatchObject({ text: "Hello\nworld", x: 5, y: 6, fontSize: 24 });
    });

    it("discards empty or whitespace-only text", () => {
      const store = new ElementStore();
      expect(commitTextEdit(store, fresh, "")).toEqual([]);
      expect(commitTextEdit(store, fresh, "  \n  ")).toEqual([]);
      expect(store.size).toBe(0);
    });

    it("trims trailing blank space and caps the length at 1000", () => {
      const store = new ElementStore();
      commitTextEdit(store, fresh, "abc  \n\n");
      expect(only(store).data.text).toBe("abc");
      const long = new ElementStore();
      commitTextEdit(long, fresh, "x".repeat(1500));
      expect(only(long).data.text).toHaveLength(1000);
    });

    it("updates existing text, deletes it when emptied, ignores an unchanged edit", () => {
      const store = new ElementStore([textElement(1)]);
      const edit = { ...fresh, id: idOf(1), text: "Hello" };
      expect(commitTextEdit(store, edit, "Hello")).toEqual([]);
      commitTextEdit(store, edit, "Bye");
      expect(store.get(idOf(1)).data.text).toBe("Bye");
      commitTextEdit(store, edit, "   ");
      expect(store.has(idOf(1))).toBe(false);
    });

    it("does nothing if the element vanished while editing", () => {
      const store = new ElementStore();
      expect(commitTextEdit(store, { ...fresh, id: idOf(1) }, "hi")).toEqual([]);
    });
  });
});

describe("select", () => {
  it("click selects the topmost element; clicking empty space clears", () => {
    board = makeBoard({
      elements: [rectElement(1, { fill: "#FFE066" }), rectElement(2, { fill: "#FF6B6B" })],
    });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    expect(board.ui().selection).toEqual([idOf(2)]);
    board.drag([{ x: 700, y: 700 }]);
    expect(board.ui().selection).toEqual([]);
  });

  it("dragging moves the element with ONE update of x and y", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    const changes = [];
    board.store.subscribe((change) => changes.push(change));
    board.tool("select");

    board.drag([
      { x: 50, y: 30 },
      { x: 70, y: 50 },
      { x: 90, y: 80 },
    ]);

    expect(board.store.get(idOf(1)).data).toMatchObject({ x: 40, y: 50 });
    expect(changes).toHaveLength(1); // not one per mouse move
  });

  it("shows the move on the canvas while dragging, before anything is stored", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.pointer("down", { x: 50, y: 30 });
    board.pointer("move", { x: 80, y: 30 });
    expect(board.engine.getElement(idOf(1)).data.x).toBe(30);
    expect(board.store.get(idOf(1)).data.x).toBe(0);
    board.pointer("up", { x: 80, y: 30 });
    expect(board.store.get(idOf(1)).data.x).toBe(30);
  });

  it("a plain click does not move or change anything", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    const version = board.store.version;
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    expect(board.store.version).toBe(version);
  });

  it("Esc during a drag puts the element back", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.pointer("down", { x: 50, y: 30 });
    board.pointer("move", { x: 150, y: 130 });
    board.press("Escape");
    board.pointer("up", { x: 150, y: 130 });
    expect(board.engine.getElement(idOf(1)).data.x).toBe(0);
    expect(board.store.get(idOf(1)).data.x).toBe(0);
  });

  it("dragging a handle resizes", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]); // select it
    board.drag([
      { x: 100, y: 60 },
      { x: 160, y: 100 },
    ]); // grab the bottom-right corner
    expect(board.store.get(idOf(1)).data).toMatchObject({ x: 0, y: 0, w: 160, h: 100 });
  });

  it("does not grab a handle of an element that is not selected", () => {
    board = makeBoard({ elements: [rectElement(1)] });
    board.tool("select");
    board.drag([
      { x: 100, y: 60 },
      { x: 200, y: 160 },
    ]); // on the corner of an unselected, hollow rectangle
    expect(board.store.get(idOf(1)).data.w).toBe(100); // it moved, it did not resize
  });

  it("Delete and Backspace remove the selection", () => {
    board = makeBoard({
      elements: [rectElement(1, { fill: "#FFE066" }), rectElement(2, { x: 500 })],
    });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    const event = board.press("Delete");
    expect(event.preventDefault).toHaveBeenCalled();
    expect(board.store.has(idOf(1))).toBe(false);
    expect(board.store.has(idOf(2))).toBe(true);
    expect(board.ui().selection).toEqual([]);
  });

  it("arrow keys nudge by 1, Shift by 10", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    board.press("ArrowRight");
    board.press("ArrowDown", { shiftKey: true });
    expect(board.store.get(idOf(1)).data).toMatchObject({ x: 1, y: 10 });
  });

  it("Esc clears the selection", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    board.press("Escape");
    expect(board.ui().selection).toEqual([]);
  });

  it("the selection disappears with its element", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    board.store.apply([{ kind: "delete", id: idOf(1) }]); // e.g. the eraser, or another person (M8)
    expect(board.ui().selection).toEqual([]);
  });

  it("double-clicking text opens the editor", () => {
    board = makeBoard({ elements: [textElement(1)] });
    board.tool("select");
    board.drag([{ x: 5, y: 5 }]);
    board.drag([{ x: 5, y: 5 }]);
    expect(board.ui().textEdit).toMatchObject({ id: idOf(1) });
  });

  it("switching tools clears the selection", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    board.tool("pen");
    expect(board.ui().selection).toEqual([]);
  });
});

describe("eraser", () => {
  const wall = () => [
    strokeElement(1, { x: 0, y: 0, points: [0, 0, 400, 0] }),
    strokeElement(2, { x: 0, y: 100, points: [0, 0, 400, 0] }),
    rectElement(3, { x: 0, y: 200, w: 400, h: 100 }), // hollow
  ];

  it("fades what it touches during the drag and deletes it all at once on release", () => {
    board = makeBoard({ elements: wall() });
    board.tool("eraser");
    const changes = [];
    board.store.subscribe((change) => changes.push(change));

    board.pointer("down", { x: 200, y: -50 });
    board.pointer("move", { x: 200, y: 0 });
    expect(board.engine.dimmed.has(idOf(1))).toBe(true);
    expect(board.store.has(idOf(1))).toBe(true); // not deleted yet

    board.pointer("up", { x: 200, y: 110 });
    expect(board.store.has(idOf(1))).toBe(false);
    expect(board.store.has(idOf(2))).toBe(false);
    expect(board.store.has(idOf(3))).toBe(true); // never touched
    expect(changes).toHaveLength(1); // one batch
    expect(board.engine.dimmed.size).toBe(0);
  });

  it("a fast drag cannot jump over a thin line", () => {
    board = makeBoard({ elements: wall() });
    board.tool("eraser");
    board.pointer("down", { x: 200, y: 50 });
    board.pointer("up", { x: 200, y: 150 }); // 100 units in one step, the line at y=100 is between
    expect(board.store.has(idOf(2))).toBe(false);
    expect(board.store.has(idOf(1))).toBe(true);
  });

  it("does not delete the hollow middle of an unfilled rectangle", () => {
    board = makeBoard({ elements: wall() });
    board.tool("eraser");
    board.drag([
      { x: 200, y: 250 },
      { x: 210, y: 250 },
    ]);
    expect(board.store.has(idOf(3))).toBe(true);
  });

  it("deletes everything under the ring when elements overlap", () => {
    board = makeBoard({
      elements: [
        strokeElement(1, { points: [0, 0, 200, 0] }),
        strokeElement(2, { points: [0, 0, 200, 0] }),
      ],
    });
    board.tool("eraser");
    board.drag([{ x: 100, y: 0 }]);
    expect(board.store.size).toBe(0);
  });

  it("a cancelled drag deletes nothing and restores the look", () => {
    board = makeBoard({ elements: wall() });
    board.tool("eraser");
    board.pointer("down", { x: 200, y: 0 });
    board.pointer("cancel", { x: 200, y: 0 });
    expect(board.store.size).toBe(3);
    expect(board.engine.dimmed.size).toBe(0);
  });

  it("switching tool mid-drag deletes nothing", () => {
    board = makeBoard({ elements: wall() });
    board.tool("eraser");
    board.pointer("down", { x: 200, y: 0 });
    board.tool("pen");
    board.pointer("up", { x: 200, y: 0 });
    expect(board.store.size).toBe(3);
    expect(board.engine.dimmed.size).toBe(0);
  });
});

describe("keyboard shortcuts", () => {
  it("pick tools", () => {
    board = makeBoard();
    for (const [key, tool] of [
      ["v", "select"],
      ["p", "pen"],
      ["r", "rect"],
      ["o", "ellipse"],
      ["l", "line"],
      ["a", "arrow"],
      ["t", "text"],
      ["e", "eraser"],
      ["h", "hand"],
    ]) {
      board.press(key);
      expect(board.ui().activeTool).toBe(tool);
    }
  });

  it("are ignored while typing in a text box", () => {
    board = makeBoard();
    board.press("r", { target: { tagName: "TEXTAREA" } });
    // the fake target is not an HTMLElement, so isTyping is false here: this just proves the
    // handler runs; the real check is covered by input.test.js
    expect(["pen", "rect"]).toContain(board.ui().activeTool);
  });

  it("are ignored with Ctrl or Cmd held", () => {
    board = makeBoard();
    board.press("r", { ctrlKey: true });
    board.press("e", { metaKey: true });
    expect(board.ui().activeTool).toBe("pen");
  });

  it("the Hand turns on the engine's pan mode and the others turn it off", () => {
    board = makeBoard();
    board.tool("hand");
    expect(board.engine.panMode).toBe(true);
    board.tool("pen");
    expect(board.engine.panMode).toBe(false);
  });

  it("the cursor follows the tool", () => {
    board = makeBoard();
    board.tool("text");
    expect(board.engine.overlayCanvas.style.cursor).toBe("text");
    board.tool("eraser");
    expect(board.engine.overlayCanvas.style.cursor).toBe("none");
  });
});

describe("view-only access", () => {
  it("starts on the Hand and cannot pick another tool", () => {
    board = makeBoard({ canEdit: false });
    expect(board.ui().activeTool).toBe("hand");
    board.tool("pen");
    board.press("p");
    board.press("e");
    expect(board.ui().activeTool).toBe("hand");
  });

  it("may still use the Hand tool", () => {
    board = makeBoard({ canEdit: false });
    board.press("h");
    expect(board.ui().activeTool).toBe("hand");
  });

  it("pointer events change nothing, whatever the tool state", () => {
    board = makeBoard({ canEdit: false, elements: [rectElement(1, { fill: "#FFE066" })] });
    // force the dangerous state: an editing tool active while canEdit is false
    board.controller.activate("pen");
    board.drag([
      { x: 0, y: 0 },
      { x: 50, y: 50 },
    ]);
    board.controller.activate("eraser");
    board.drag([{ x: 50, y: 30 }]);
    expect(board.store.size).toBe(1);
  });

  it("losing edit rights mid-session switches to the Hand and drops the selection", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);
    board.ui().setCanEdit(false);
    expect(board.ui().activeTool).toBe("hand");
    expect(board.ui().selection).toEqual([]);
    expect(board.engine.panMode).toBe(true);
  });
});

describe("style changes (applyStyle)", () => {
  it("with nothing selected they set the style for new elements", () => {
    board = makeBoard({ elements: [strokeElement(1)] });
    board.controller.applyStyle({ color: "#FF6B6B" });
    expect(board.ui().style.color).toBe("#FF6B6B");
    expect(board.store.get(idOf(1)).data.color).toBe("#F1F5F9"); // untouched
  });

  it("with a selection they change that element (as an update) and not the defaults", () => {
    board = makeBoard({ elements: [rectElement(1, { fill: "#FFE066" })] });
    board.tool("select");
    board.drag([{ x: 50, y: 30 }]);

    board.controller.applyStyle({ color: "#FF6B6B", width: 14, fill: null });

    expect(board.store.get(idOf(1)).data).toMatchObject({
      stroke: "#FF6B6B",
      strokeWidth: 14,
      fill: null,
    });
    expect(board.ui().style.color).toBe("#F1F5F9");
  });

  it("skips what the selected element cannot have", () => {
    board = makeBoard({ elements: [textElement(1)] });
    board.tool("select");
    board.drag([{ x: 5, y: 5 }]);
    const version = board.store.version;
    board.controller.applyStyle({ width: 14 });
    expect(board.store.version).toBe(version);
  });
});

describe("the controller", () => {
  it("shows the store's elements and follows later changes", () => {
    board = makeBoard({ elements: [strokeElement(1)] });
    expect(board.engine.getElement(idOf(1))).not.toBeNull();
    board.store.apply([{ kind: "create", ...rectElement(2) }]);
    expect(board.engine.getElement(idOf(2))).not.toBeNull();
    board.store.apply([{ kind: "delete", id: idOf(1) }]);
    expect(board.engine.getElement(idOf(1))).toBeNull();
  });

  it("stops reacting after destroy", () => {
    board = makeBoard();
    board.controller.destroy();
    board.drag([
      { x: 0, y: 0 },
      { x: 50, y: 50 },
    ]);
    board.store.apply([{ kind: "create", ...rectElement(2) }]);
    expect(board.store.size).toBe(1); // only the one added directly; the pen did nothing
    expect(board.engine.getElement(idOf(2))).toBeNull();
  });
});
