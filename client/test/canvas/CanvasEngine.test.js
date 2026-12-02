import { describe, expect, it, vi } from "vitest";
import { CanvasEngine } from "../../src/features/canvas/engine/CanvasEngine.js";
import { makeSampleElements, seededRandom } from "../../src/features/canvas/dev/sampleData.js";

// --- test doubles: a canvas that records what is drawn on it ----------------------------------------

function fakeCanvas() {
  const calls = []; // every drawing call, in order: { name, args }
  const state = {};
  const ctx = new Proxy(
    {},
    {
      get(_, name) {
        if (name === "measureText") return (text) => ({ width: String(text).length * 8 });
        if (name === "calls") return calls;
        if (name in state) return state[name];
        return (...args) => calls.push({ name, args, ...snapshot() });
      },
      set(_, name, value) {
        state[name] = value;
        return true;
      },
    },
  );
  // The colour in force at the moment of the call, so tests can tell what was filled with what.
  const snapshot = () => ({ fillStyle: state.fillStyle, strokeStyle: state.strokeStyle });
  const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx, calls };
  return canvas;
}

/** An engine with fake canvases and a manual animation-frame queue (we decide when frames run). */
function setup({ width = 1000, height = 600, dpr = 1 } = {}) {
  const staticCanvas = fakeCanvas();
  const overlayCanvas = fakeCanvas();
  const frames = [];
  const engine = new CanvasEngine({
    staticCanvas,
    overlayCanvas,
    raf: (callback) => frames.push(callback) && frames.length,
    caf: vi.fn(),
  });
  engine.resize(width, height, dpr);

  return {
    engine,
    staticCanvas,
    overlayCanvas,
    frames,
    /** Run the queued animation frame, like the browser would. */
    runFrame: () => frames.splice(0).forEach((callback) => callback()),
    drawn: (canvas) =>
      canvas.calls.filter((c) => ["fillRect", "strokeRect", "arc", "stroke"].includes(c.name)),
  };
}

const note = (id, x, y, z = 1, color = "#A8EFCF") => ({
  id,
  type: "note",
  z,
  data: { x, y, w: 100, h: 100, text: "", color, fontSize: 18 },
});
/** How many sticky notes were drawn (each is a shadow rectangle + a coloured rectangle). */
const notesDrawn = (canvas, color) =>
  canvas.calls.filter((c) => c.name === "fillRect" && c.fillStyle === color).length;

describe("sizing and the first view", () => {
  it("sizes the canvases to size x pixel ratio", () => {
    const { staticCanvas, overlayCanvas } = setup({ width: 800, height: 400, dpr: 2 });
    expect([staticCanvas.width, staticCanvas.height]).toEqual([1600, 800]);
    expect([overlayCanvas.width, overlayCanvas.height]).toEqual([1600, 800]);
  });

  it("caps the pixel ratio at 2 (a 3x phone screen costs speed for little gain)", () => {
    const { staticCanvas, engine } = setup({ width: 100, height: 100, dpr: 3 });
    expect(staticCanvas.width).toBe(200);
    expect(engine.dpr).toBe(2);
  });

  it("puts the board's origin in the middle of the screen the first time", () => {
    const { engine } = setup({ width: 1000, height: 600 });
    expect(engine.getViewport()).toEqual({ panX: 500, panY: 300, zoom: 1 });
  });

  it("keeps the view when the window is resized later", () => {
    const { engine } = setup({ width: 1000, height: 600 });
    engine.panBy(40, 40);
    engine.resize(1200, 700, 1);
    expect(engine.getViewport().panX).toBe(540);
  });
});

describe("render loop", () => {
  it("never draws immediately: a change only asks for ONE frame", () => {
    const { engine, frames, runFrame, staticCanvas } = setup();
    runFrame(); // let the frame requested by the first resize happen, like a browser would
    staticCanvas.calls.length = 0;

    engine.upsert(note("a", 0, 0));
    engine.upsert(note("b", 50, 50));
    engine.panBy(10, 10);

    expect(frames).toHaveLength(1); // three changes, one scheduled frame
    expect(staticCanvas.calls).toHaveLength(0); // nothing drawn yet
  });

  it("draws once when the frame runs, and then stays idle until something changes", () => {
    const { engine, frames, runFrame, staticCanvas } = setup();
    runFrame();
    engine.upsert(note("a", 0, 0));
    runFrame();
    const drawnAfterFirst = staticCanvas.calls.length;
    expect(drawnAfterFirst).toBeGreaterThan(0);

    runFrame(); // nothing changed: no frame was even requested
    expect(frames).toHaveLength(0);
    expect(staticCanvas.calls).toHaveLength(drawnAfterFirst);
  });

  it("redrawing only the overlay leaves the static canvas alone", () => {
    const { engine, runFrame, staticCanvas, overlayCanvas } = setup();
    engine.upsert(note("a", 0, 0));
    runFrame();
    const staticCalls = staticCanvas.calls.length;
    const painter = vi.fn();
    engine.setOverlayPainter(painter);
    runFrame();

    expect(painter).toHaveBeenCalledTimes(1);
    expect(staticCanvas.calls).toHaveLength(staticCalls);
    expect(overlayCanvas.calls.some((c) => c.name === "clearRect")).toBe(true);
  });

  it("the overlay painter draws in world coordinates (transform applied first)", () => {
    const { engine, runFrame, overlayCanvas } = setup({ dpr: 2 });
    engine.setOverlayPainter(() => {});
    runFrame();

    const transforms = overlayCanvas.calls.filter((c) => c.name === "setTransform");
    // First the plain reset, then pixel ratio 2 x zoom 1 with the pan (500, 300) doubled.
    expect(transforms.at(-1).args).toEqual([2, 0, 0, 2, 1000, 600]);
  });

  it("stops scheduling frames after destroy", () => {
    const { engine, frames } = setup();
    frames.length = 0;
    engine.destroy();
    engine.upsert(note("a", 0, 0));
    expect(frames).toHaveLength(0);
  });
});

describe("elements", () => {
  it("setElements replaces everything, upsert replaces one, remove deletes one", () => {
    const { engine } = setup();
    engine.setElements([note("a", 0, 0), note("b", 500, 0)]);
    expect(engine.getElements().map((e) => e.id)).toEqual(["a", "b"]);

    engine.upsert({ ...note("a", 0, 0), data: { ...note("a", 0, 0).data, x: 9000 } });
    expect(engine.getElement("a").data.x).toBe(9000);
    expect(engine.getElements()).toHaveLength(2);

    engine.remove("b");
    expect(engine.getElement("b")).toBeNull();
    engine.remove("b"); // removing something that is not there is harmless
    expect(engine.getElements()).toHaveLength(1);
  });

  it("returns elements in drawing order: by z, then id", () => {
    const { engine } = setup();
    engine.setElements([note("b", 0, 0, 2), note("c", 0, 0, 1), note("a", 0, 0, 2)]);
    expect(engine.getElements().map((e) => e.id)).toEqual(["c", "a", "b"]);
  });

  it("ignores an element with nothing to draw, and drops an old copy of it", () => {
    const { engine } = setup();
    const empty = {
      id: "s",
      type: "stroke",
      z: 1,
      data: { x: 0, y: 0, points: [], width: 2, color: "#fff" },
    };
    engine.upsert(empty);
    expect(engine.getElement("s")).toBeNull();

    engine.upsert({ ...empty, data: { ...empty.data, points: [0, 0, 5, 5] } });
    expect(engine.getElement("s")).not.toBeNull();
    engine.upsert(empty); // edited down to nothing
    expect(engine.getElement("s")).toBeNull();
  });
});

describe("drawing only what is visible", () => {
  it("draws notes inside the view and skips the ones far outside it", () => {
    const { engine, runFrame, staticCanvas } = setup(); // view covers world x -500..500, y -300..300
    engine.setElements([
      note("inside", 0, 0, 1, "#A8EFCF"),
      note("far-right", 20_000, 0, 2, "#FFC4A6"),
      note("far-below", 0, 20_000, 3, "#13A8FF"),
    ]);
    runFrame();

    expect(notesDrawn(staticCanvas, "#A8EFCF")).toBe(1);
    expect(notesDrawn(staticCanvas, "#FFC4A6")).toBe(0);
    expect(notesDrawn(staticCanvas, "#13A8FF")).toBe(0);
    expect(engine.stats.lastDrawnCount).toBe(1);
  });

  it("draws a note once it is panned into view", () => {
    const { engine, runFrame, staticCanvas } = setup();
    engine.setElements([note("far", 3000, 0, 1, "#FFC4A6")]);
    runFrame();
    expect(notesDrawn(staticCanvas, "#FFC4A6")).toBe(0);

    engine.panBy(-2800, 0); // the note is now at screen x ~ 700
    runFrame();
    expect(notesDrawn(staticCanvas, "#FFC4A6")).toBe(1);
  });

  it("draws elements bottom to top (by z), whatever order they were added in", () => {
    const { engine, runFrame, staticCanvas } = setup();
    engine.setElements([note("top", 0, 0, 9, "#13A8FF"), note("bottom", 0, 0, 1, "#FFC4A6")]);
    runFrame();

    const order = staticCanvas.calls
      .filter((c) => c.name === "fillRect" && ["#13A8FF", "#FFC4A6"].includes(c.fillStyle))
      .map((c) => c.fillStyle);
    expect(order).toEqual(["#FFC4A6", "#13A8FF"]);
  });

  it("skips elements too small to see when zoomed far out", () => {
    const { engine, runFrame, staticCanvas } = setup();
    engine.setElements([
      {
        id: "dot",
        type: "shape",
        z: 1,
        data: { kind: "rect", x: 0, y: 0, w: 2, h: 2, strokeWidth: 0, stroke: "#fff", fill: null },
      },
    ]);
    engine.setZoom(0.1);
    runFrame();
    const strokeRects = staticCanvas.calls.filter((c) => c.name === "strokeRect").length;
    expect(strokeRects).toBe(0); // 2 units x 0.1 zoom = 0.2 px: invisible
  });
});

describe("viewport actions", () => {
  it("emits a viewport event when panning or zooming", () => {
    const { engine } = setup();
    const seen = vi.fn();
    const stopListening = engine.on("viewport", seen);

    engine.panBy(10, 0);
    engine.zoomBy(2);
    expect(seen).toHaveBeenCalledTimes(2);
    expect(seen.mock.calls[1][0].zoom).toBe(2);

    stopListening();
    engine.panBy(1, 1);
    expect(seen).toHaveBeenCalledTimes(2); // no longer listening
  });

  it("zoomBy zooms around the middle of the screen; setZoom(1) goes back to 100 %", () => {
    const { engine } = setup({ width: 1000, height: 600 });
    const middle = { x: 500, y: 300 };
    const underMiddle = engine.screenToWorld(middle);

    engine.zoomBy(2);
    expect(engine.getViewport().zoom).toBe(2);
    expect(engine.worldToScreen(underMiddle)).toEqual(middle); // the middle stayed put

    engine.setZoom(1);
    expect(engine.getViewport().zoom).toBe(1);
  });

  it("zoomAt keeps the point under the cursor fixed", () => {
    const { engine } = setup();
    const cursor = { x: 800, y: 100 };
    const under = engine.screenToWorld(cursor);

    engine.zoomAt(cursor, 1.7);

    const after = engine.worldToScreen(under);
    expect(after.x).toBeCloseTo(cursor.x, 6);
    expect(after.y).toBeCloseTo(cursor.y, 6);
  });

  it("fitContent shows every element; on an empty board it returns to the origin at 100 %", () => {
    const { engine } = setup({ width: 1000, height: 600 });
    engine.setElements([note("a", -3000, -2000), note("b", 3000, 2000)]);
    engine.fitContent();

    const topLeft = engine.worldToScreen({ x: -3000, y: -2000 });
    const bottomRight = engine.worldToScreen({ x: 3100, y: 2100 });
    expect(topLeft.x).toBeGreaterThanOrEqual(0);
    expect(topLeft.y).toBeGreaterThanOrEqual(0);
    expect(bottomRight.x).toBeLessThanOrEqual(1000);
    expect(bottomRight.y).toBeLessThanOrEqual(600);

    engine.setElements([]);
    engine.fitContent();
    expect(engine.getViewport()).toEqual({ panX: 500, panY: 300, zoom: 1 });
  });
});

describe("questions about the board", () => {
  it("queryRect returns the elements touching an area, in drawing order", () => {
    const { engine } = setup();
    engine.setElements([note("a", 0, 0, 2), note("b", 50, 50, 1), note("far", 5000, 5000, 3)]);

    const found = engine.queryRect({ minX: -10, minY: -10, maxX: 80, maxY: 80 });

    expect(found.map((e) => e.id)).toEqual(["b", "a"]);
  });

  it("hitTest returns the topmost element at a point, or null", () => {
    const { engine } = setup();
    engine.setElements([note("under", 0, 0, 1), note("over", 50, 50, 2)]);

    expect(engine.hitTest({ x: 75, y: 75 }).id).toBe("over");
    expect(engine.hitTest({ x: 10, y: 10 }).id).toBe("under");
    expect(engine.hitTest({ x: 900, y: 900 })).toBeNull();
  });

  it("hitTest keeps the same SCREEN-pixel tolerance at every zoom", () => {
    const { engine } = setup();
    engine.setElements([note("n", 0, 0, 1)]);
    const justOutside = { x: -4, y: 50 }; // 4 world units left of the note

    expect(engine.hitTest(justOutside)).toBeNull(); // notes have no extra reach
    const line = {
      id: "l",
      type: "shape",
      z: 1,
      data: {
        kind: "line",
        x: 0,
        y: 0,
        x2: 100,
        y2: 0,
        strokeWidth: 2,
        stroke: "#fff",
        fill: null,
      },
    };
    engine.setElements([line]);
    expect(engine.hitTest({ x: 50, y: 5 })).not.toBeNull(); // 5 units away at 100 %: within ~7
    engine.setZoom(4);
    expect(engine.hitTest({ x: 50, y: 5 })).toBeNull(); // at 400 % the same 5 units is 20 px: too far
    expect(engine.hitTest({ x: 50, y: 1.5 })).not.toBeNull(); // 1.5 units = 6 px: still a hit
  });

  it("exportBounds is the rectangle holding everything, or null on an empty board", () => {
    const { engine } = setup();
    expect(engine.exportBounds()).toBeNull();

    engine.setElements([note("a", -100, -50), note("b", 400, 300)]);
    expect(engine.exportBounds()).toEqual({ minX: -100, minY: -50, maxX: 500, maxY: 400 });
  });
});

describe("pan mode and cursor", () => {
  it("shows a grab cursor in pan mode and the default otherwise", () => {
    const { engine, overlayCanvas } = setup();
    engine.setPanMode(true);
    expect(overlayCanvas.style.cursor).toBe("grab");
    engine.setPanMode(false);
    expect(overlayCanvas.style.cursor).toBe("default");
  });

  it("lets a tool set its own cursor, which pan mode temporarily overrides", () => {
    const { engine, overlayCanvas } = setup();
    engine.setCursor("crosshair");
    expect(overlayCanvas.style.cursor).toBe("crosshair");
    engine.setPanMode(true);
    expect(overlayCanvas.style.cursor).toBe("grab");
    engine.setPanMode(false);
    expect(overlayCanvas.style.cursor).toBe("crosshair");
  });
});

describe("sample data (used by the performance lab)", () => {
  it("is repeatable: the same seed gives the same board", () => {
    expect(makeSampleElements(50, 7)).toEqual(makeSampleElements(50, 7));
    expect(makeSampleElements(50, 7)).not.toEqual(makeSampleElements(50, 8));
  });

  it("makes the requested number of elements with unique ids and a mix of kinds", () => {
    const elements = makeSampleElements(1000, 3);
    expect(elements).toHaveLength(1000);
    expect(new Set(elements.map((e) => e.id)).size).toBe(1000);
    expect(new Set(elements.map((e) => e.type))).toEqual(
      new Set(["stroke", "shape", "text", "note"]),
    );
  });

  it("every generated element is accepted by the engine", () => {
    const { engine } = setup();
    engine.setElements(makeSampleElements(500, 11));
    expect(engine.getElements()).toHaveLength(500);
    expect(engine.exportBounds()).not.toBeNull();
  });

  it("the random generator stays within [0, 1)", () => {
    const random = seededRandom(42);
    for (let i = 0; i < 1000; i++) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});
