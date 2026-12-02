import { vi } from "vitest";
import { CanvasEngine } from "../../src/features/canvas/engine/CanvasEngine.js";
import { ElementStore } from "../../src/features/canvas/ElementStore.js";
import { History } from "../../src/features/canvas/history/History.js";
import { ToolController } from "../../src/features/canvas/tools/ToolController.js";
import { useCanvasUi } from "../../src/store/canvasUi.js";

// Test doubles shared by the canvas tests: a canvas that swallows drawing calls, an engine on top
// of it, and a whole "board" (engine + store + tool controller) driven with fake pointer events.

export function fakeCanvas() {
  const ctx = new Proxy(
    {},
    {
      get(target, name) {
        if (name === "measureText") return (text) => ({ width: String(text).length * 8 });
        if (name in target) return target[name];
        return () => {};
      },
      set(target, name, value) {
        target[name] = value;
        return true;
      },
    },
  );
  return { width: 0, height: 0, style: {}, getContext: () => ctx };
}

export function makeEngine({ width = 1000, height = 600 } = {}) {
  const engine = new CanvasEngine({
    staticCanvas: fakeCanvas(),
    overlayCanvas: fakeCanvas(),
    raf: () => 1,
    caf: vi.fn(),
  });
  engine.resize(width, height, 1); // the board's origin (0, 0) is now at screen (500, 300)
  return engine;
}

/** A complete board with the given role, ready to be driven by pointer() and press(). */
export function makeBoard({ canEdit = true, elements = [], broadcast, onExport } = {}) {
  const engine = makeEngine();
  const store = new ElementStore(elements);

  const keyListeners = [];
  const container = {
    addEventListener: (name, listener) => name === "keydown" && keyListeners.push(listener),
    removeEventListener: (name, listener) => {
      const at = keyListeners.indexOf(listener);
      if (name === "keydown" && at >= 0) keyListeners.splice(at, 1);
    },
  };

  useCanvasUi.getState().reset(canEdit);
  const notices = [];
  const history = new History({
    store,
    enabled: canEdit,
    notify: (notice) => notices.push(notice),
  });
  const controller = new ToolController({
    engine,
    store,
    container,
    ui: useCanvasUi,
    broadcast,
    history,
    onExport,
  });
  const ui = () => useCanvasUi.getState();

  /** Send a pointer event at a WORLD position. */
  const pointer = (phase, world, extra = {}) =>
    engine.emit("pointer", {
      phase,
      world,
      screen: engine.worldToScreen(world),
      points: extra.points ?? [world],
      pointerType: "mouse",
      pointerId: 1,
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      ...extra,
    });

  /** A whole drag: down, a move for each point, up. */
  const drag = (path, extra = {}) => {
    const [first, ...rest] = path;
    pointer("down", first, extra);
    for (const point of rest.slice(0, -1)) pointer("move", point, extra);
    const last = rest.at(-1) ?? first;
    pointer("up", last, extra);
  };

  /** Press a key on the board. */
  const press = (key, extra = {}) => {
    const event = { key, target: container, preventDefault: vi.fn(), ...extra };
    keyListeners.forEach((listener) => listener(event));
    return event;
  };

  return {
    engine,
    store,
    controller,
    history,
    notices,
    ui,
    pointer,
    drag,
    press,
    tool: (id) => ui().setTool(id),
  };
}

const ID_CHARS = "abcdefghijklmnop";
/** A valid element id made from a number. */
export const idOf = (n) => `el_${ID_CHARS[n % 16]}${String(n).padStart(6, "0")}`;

export const strokeElement = (n, overrides = {}) => ({
  id: idOf(n),
  type: "stroke",
  z: n,
  data: {
    x: 0,
    y: 0,
    points: [0, 0, 100, 0],
    color: "#F1F5F9",
    width: 4,
    opacity: 1,
    ...overrides,
  },
});

export const rectElement = (n, overrides = {}) => ({
  id: idOf(n),
  type: "shape",
  z: n,
  data: {
    kind: "rect",
    x: 0,
    y: 0,
    w: 100,
    h: 60,
    x2: 0,
    y2: 0,
    stroke: "#13A8FF",
    strokeWidth: 4,
    fill: null,
    ...overrides,
  },
});

export const textElement = (n, overrides = {}) => ({
  id: idOf(n),
  type: "text",
  z: n,
  data: { x: 0, y: 0, text: "Hello", fontSize: 24, color: "#F1F5F9", w: null, ...overrides },
});

export const noteElementFor = (n, overrides = {}) => ({
  id: idOf(n),
  type: "note",
  z: n,
  data: { x: 0, y: 0, w: 200, h: 200, text: "Idea", color: "#A8EFCF", fontSize: 18, ...overrides },
});
