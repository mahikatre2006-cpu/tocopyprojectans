import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkBrowserSupport } from "../../src/lib/browserSupport.js";
import { useAnnounceStore, announce } from "../../src/store/announceStore.js";
import { useAuthStore } from "../../src/store/authStore.js";
import { TOAST_MS, toast, useToastStore } from "../../src/store/toastStore.js";
import { RemoteAnnouncer } from "../../src/features/canvas/a11y/RemoteAnnouncer.js";
import { attachInput } from "../../src/features/canvas/engine/input.js";
import { History } from "../../src/features/canvas/history/History.js";
import { describeElement } from "../../src/features/canvas/outline/describeElement.js";
import { SHORTCUT_GROUPS } from "../../src/features/canvas/help/shortcuts.js";
import { TOOLS } from "../../src/features/canvas/tools/toolInfo.js";
import { CursorState } from "../../src/features/presence/CursorState.js";
import { ElementStore } from "../../src/features/canvas/ElementStore.js";
import {
  idOf,
  makeBoard,
  makeEngine,
  noteElementFor,
  rectElement,
  strokeElement,
  textElement,
} from "../canvas/helpers.js";

let board;
afterEach(() => board?.controller.destroy());

describe("browser support check (M13-10)", () => {
  const goodWindow = () => ({
    PointerEvent: class {},
    ResizeObserver: class {},
    WebSocket: class {},
    document: { createElement: () => ({ getContext: () => ({}) }) },
  });

  it("accepts a browser that has everything", () => {
    expect(checkBrowserSupport(goodWindow())).toEqual({ supported: true, missing: [] });
  });

  it("names what is missing", () => {
    const win = goodWindow();
    delete win.PointerEvent;
    delete win.ResizeObserver;
    expect(checkBrowserSupport(win)).toEqual({
      supported: false,
      missing: ["Pointer Events", "ResizeObserver"],
    });
  });

  it("notices a browser without the 2D canvas", () => {
    const win = goodWindow();
    win.document.createElement = () => ({ getContext: () => null });
    expect(checkBrowserSupport(win).missing).toEqual(["canvas drawing"]);
    win.document.createElement = () => {
      throw new Error("boom");
    };
    expect(checkBrowserSupport(win).supported).toBe(false);
  });

  it("does not complain when there is no window at all (server-side or tests)", () => {
    expect(checkBrowserSupport(null).supported).toBe(true);
  });
});

describe("toasts (M13-04)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToastStore.getState().clear();
  });
  afterEach(() => vi.useRealTimers());

  const texts = () => useToastStore.getState().toasts.map((t) => t.text);

  it("show a message and remove it by themselves after 6 seconds", () => {
    toast("Link copied");
    expect(texts()).toEqual(["Link copied"]);
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(texts()).toEqual(["Link copied"]);
    vi.advanceTimersByTime(2);
    expect(texts()).toEqual([]);
    expect(TOAST_MS).toBe(6000);
  });

  it("can be marked as errors", () => {
    toast("Could not save", { kind: "error" });
    expect(useToastStore.getState().toasts[0].kind).toBe("error");
  });

  it("can be paused while someone reads, and carry on afterwards", () => {
    const id = toast("Reading this");
    useToastStore.getState().pause(id);
    vi.advanceTimersByTime(60_000);
    expect(texts()).toEqual(["Reading this"]);

    useToastStore.getState().resume(id);
    vi.advanceTimersByTime(TOAST_MS + 1);
    expect(texts()).toEqual([]);
  });

  it("can be dismissed by hand, and then do not come back", () => {
    const id = toast("Bye");
    useToastStore.getState().dismiss(id);
    expect(texts()).toEqual([]);
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(texts()).toEqual([]);
  });

  it("show at most four at once: the oldest makes room", () => {
    for (let i = 1; i <= 6; i += 1) toast(`message ${i}`);
    expect(texts()).toEqual(["message 3", "message 4", "message 5", "message 6"]);
  });

  it("ignore a resume for a toast that is gone, or that is already counting down", () => {
    const id = toast("x");
    useToastStore.getState().resume(id); // already running: no second timer
    vi.advanceTimersByTime(TOAST_MS + 1);
    expect(texts()).toEqual([]);
    expect(() => useToastStore.getState().resume(9999)).not.toThrow();
  });
});

describe("announcements for screen readers", () => {
  it("replace the message, and count even a repeated message as a new one", () => {
    announce("Selected: Drawing (1 of 3)");
    const first = useAnnounceStore.getState();
    announce("Selected: Drawing (1 of 3)");
    const second = useAnnounceStore.getState();
    expect(second.message).toBe(first.message);
    expect(second.count).toBe(first.count + 1);
  });
});

describe("describeElement", () => {
  it("names each kind of element, quoting the text of notes and text", () => {
    expect(describeElement(noteElementFor(1, { text: "Idea" }))).toBe('Sticky note: "Idea"');
    expect(describeElement(noteElementFor(1, { text: "  " }))).toBe("Sticky note (empty)");
    expect(describeElement(textElement(1, { text: "Hello" }))).toBe('Text: "Hello"');
    expect(describeElement(strokeElement(1))).toBe("Drawing");
    expect(describeElement(rectElement(1))).toBe("Rectangle");
    for (const [kind, name] of [
      ["ellipse", "Ellipse"],
      ["line", "Line"],
      ["arrow", "Arrow"],
    ]) {
      expect(describeElement(rectElement(1, { kind }))).toBe(name);
    }
  });

  it("puts long and multi-line text on one line and shortens it", () => {
    const text = "first line\n\n   second   line " + "x".repeat(60);
    const said = describeElement(noteElementFor(1, { text }));
    expect(said.startsWith('Sticky note: "first line second line xxx')).toBe(true);
    expect(said.endsWith('…"')).toBe(true);
    expect([...said.replace('Sticky note: "', "").replace('"', "")]).toHaveLength(40);
  });

  it("does not cut an emoji in half", () => {
    const said = describeElement(noteElementFor(1, { text: "😀".repeat(60) }));
    expect(said.includes("�")).toBe(false);
  });
});

describe("RemoteAnnouncer (rate-limited news about other people)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(names = { u1: "Alex", u2: "Sam" }) {
    const said = [];
    const announcer = new RemoteAnnouncer({
      nameOf: (id) => names[id],
      say: (text) => said.push(text),
      now: () => Date.now(),
    });
    return { announcer, said };
  }
  const create = (type, data = {}) => ({ kind: "create", id: "x", type, data });

  it("says what was added once things have been quiet for a moment", () => {
    const { announcer, said } = setup();
    announcer.add({ by: "u1", ops: [create("note")] });
    expect(said).toEqual([]);
    vi.advanceTimersByTime(1_600);
    expect(said).toEqual(["Alex added a sticky note."]);
  });

  it("sums up a burst in one sentence instead of one per stroke", () => {
    const { announcer, said } = setup();
    for (let i = 0; i < 12; i += 1) {
      announcer.add({ by: "u1", ops: [create("stroke")] });
      vi.advanceTimersByTime(100);
    }
    vi.advanceTimersByTime(2_000);
    expect(said).toEqual(["Alex added 12 items."]);
  });

  it("never speaks more than once every 3 seconds", () => {
    const { announcer, said } = setup();
    announcer.add({ by: "u1", ops: [create("note")] });
    vi.advanceTimersByTime(1_600); // spoken at ~1.5 s
    announcer.add({ by: "u1", ops: [create("shape", { kind: "ellipse" })] });
    vi.advanceTimersByTime(1_600); // only ~1.6 s since the last one
    expect(said).toHaveLength(1);
    vi.advanceTimersByTime(1_500);
    expect(said).toEqual(["Alex added a sticky note.", "Alex added an ellipse."]);
  });

  it("tells people apart, and names changes and deletions", () => {
    const { announcer, said } = setup();
    announcer.add({
      by: "u1",
      ops: [
        { kind: "update", id: "a" },
        { kind: "update", id: "b" },
      ],
    });
    announcer.add({ by: "u2", ops: [{ kind: "delete", id: "c" }] });
    vi.advanceTimersByTime(1_600);
    expect(said).toEqual(["Alex changed 2 items. Sam deleted 1 item."]);
  });

  it("does not mention the tweaks that follow something a person just added", () => {
    const { announcer, said } = setup();
    announcer.add({ by: "u1", ops: [create("text"), { kind: "update", id: "x" }] });
    vi.advanceTimersByTime(1_600);
    expect(said).toEqual(["Alex added some text."]);
  });

  it("says 'Someone' for a person it does not know, and shortens long names", () => {
    const { announcer, said } = setup({ u2: "A very very long display name" });
    announcer.add({ by: "u9", ops: [create("note")] });
    announcer.add({ by: "u2", ops: [create("note")] });
    vi.advanceTimersByTime(1_600);
    expect(said[0]).toBe("Someone added a sticky note. A very very lon… added a sticky note.");
  });

  it("says nothing for changes that need no words, and nothing after being destroyed", () => {
    const { announcer, said } = setup();
    announcer.add({ by: "u1", ops: [] });
    vi.advanceTimersByTime(5_000);
    expect(said).toEqual([]);

    announcer.add({ by: "u1", ops: [create("note")] });
    announcer.destroy();
    vi.advanceTimersByTime(5_000);
    expect(said).toEqual([]);
  });
});

describe("Tab moves through the elements (M13-06)", () => {
  const three = () => [
    { ...rectElement(1), z: 1 },
    { ...noteElementFor(2, { text: "Idea" }), z: 2 },
    { ...strokeElement(3), z: 3 },
  ];

  it("selects the first, then the next, in drawing order, and says which one", () => {
    board = makeBoard({ elements: three() });
    board.tool("pen");

    const first = board.press("Tab");
    expect(first.preventDefault).toHaveBeenCalled();
    expect(board.ui().activeTool).toBe("select"); // arrows, Enter and Delete now work on it
    expect(board.ui().selection).toEqual([idOf(1)]);
    expect(useAnnounceStore.getState().message).toBe("Rectangle (1 of 3)");

    board.press("Tab");
    expect(board.ui().selection).toEqual([idOf(2)]);
    expect(useAnnounceStore.getState().message).toBe('Sticky note: "Idea" (2 of 3)');
  });

  it("walks backwards with Shift+Tab, starting at the last element", () => {
    board = makeBoard({ elements: three() });
    board.press("Tab", { shiftKey: true });
    expect(board.ui().selection).toEqual([idOf(3)]);
    board.press("Tab", { shiftKey: true });
    expect(board.ui().selection).toEqual([idOf(2)]);
  });

  it("lets Tab leave the board after the last element (and Shift+Tab before the first)", () => {
    board = makeBoard({ elements: three() });
    board.ui().setSelection([idOf(3)]);
    const past = board.press("Tab");
    expect(past.preventDefault).not.toHaveBeenCalled(); // focus moves on
    expect(board.ui().selection).toEqual([idOf(3)]); // still selected: the style panel is next

    board.ui().setSelection([idOf(1)]);
    const before = board.press("Tab", { shiftKey: true });
    expect(before.preventDefault).not.toHaveBeenCalled();
  });

  it("brings an element that is far away into view", () => {
    board = makeBoard({ elements: [{ ...rectElement(1, { x: 5000, y: 5000 }), z: 1 }] });
    board.press("Tab");
    const onScreen = board.engine.worldToScreen({ x: 5000, y: 5000 });
    expect(onScreen.x).toBeGreaterThan(0);
    expect(onScreen.x).toBeLessThan(1000);
  });

  it("leaves Tab alone on an empty board, with other keys held, and for viewers", () => {
    board = makeBoard({ elements: [] });
    expect(board.press("Tab").preventDefault).not.toHaveBeenCalled();
    board.controller.destroy();

    board = makeBoard({ elements: three() });
    expect(board.press("Tab", { ctrlKey: true }).preventDefault).not.toHaveBeenCalled();
    expect(board.press("Tab", { altKey: true }).preventDefault).not.toHaveBeenCalled();
    board.controller.destroy();

    board = makeBoard({ canEdit: false, elements: three() });
    expect(board.press("Tab").preventDefault).not.toHaveBeenCalled();
    expect(board.ui().selection).toEqual([]);
  });

  it("selectElement gives a viewer a look at an element without selecting it", () => {
    board = makeBoard({ canEdit: false, elements: [{ ...rectElement(1, { x: 5000 }), z: 1 }] });
    board.controller.selectElement(idOf(1));
    expect(board.ui().selection).toEqual([]);
    expect(board.ui().activeTool).toBe("hand");
    expect(useAnnounceStore.getState().message).toBe("Selected: Rectangle");
  });

  it("selectElement ignores an element that does not exist", () => {
    board = makeBoard();
    expect(() => board.controller.selectElement("nope")).not.toThrow();
  });
});

describe("adding text with the keyboard", () => {
  it("Enter with the Text tool opens the text box in the middle of the screen", () => {
    board = makeBoard();
    board.ui().setStyle({ color: "#B197FC", fontSize: 32 });
    board.tool("text");
    const event = board.press("Enter");
    expect(event.preventDefault).toHaveBeenCalled();
    expect(board.ui().textEdit).toMatchObject({
      id: null,
      x: 0,
      y: 0,
      text: "",
      fontSize: 32,
      color: "#B197FC",
    });
  });

  it("opens it where the view is looking after moving around", () => {
    board = makeBoard();
    board.engine.panBy(-200, -100); // the middle of the screen is now at world (200, 100)
    board.tool("text");
    board.press("Enter");
    expect(board.ui().textEdit).toMatchObject({ x: 200, y: 100 });
  });
});

describe("engine.reveal and viewCentre", () => {
  it("does nothing for an element that is already fully visible", () => {
    const engine = makeEngine();
    engine.setElements([{ ...rectElement(1, { x: 0, y: 0 }), z: 1 }]);
    const before = { ...engine.getViewport() };
    engine.reveal(idOf(1));
    expect(engine.getViewport()).toEqual(before);
  });

  it("slides the view to put a far-away element in the middle, keeping the zoom", () => {
    const engine = makeEngine();
    engine.setElements([{ ...rectElement(1, { x: 4000, y: -3000, w: 100, h: 60 }), z: 1 }]);
    const zoom = engine.getViewport().zoom;
    engine.reveal(idOf(1));
    const middle = engine.worldToScreen({ x: 4050, y: -2970 });
    expect(middle.x).toBeCloseTo(500, 0);
    expect(middle.y).toBeCloseTo(300, 0);
    expect(engine.getViewport().zoom).toBe(zoom);
  });

  it("ignores an unknown id", () => {
    const engine = makeEngine();
    const before = { ...engine.getViewport() };
    engine.reveal("missing");
    expect(engine.getViewport()).toEqual(before);
  });

  it("viewCentre is the world point in the middle of the screen", () => {
    const engine = makeEngine();
    expect(engine.viewCentre()).toEqual({ x: 0, y: 0 });
    engine.panBy(-300, 120);
    expect(engine.viewCentre()).toEqual({ x: 300, y: -120 });
  });
});

describe("Space + arrow keys move around the board (M13-06)", () => {
  function setup() {
    const engine = makeEngine();
    const listeners = {};
    const container = {
      addEventListener: (name, fn) => (listeners[name] = fn),
      removeEventListener: () => {},
    };
    const canvas = { addEventListener() {}, removeEventListener() {}, style: {} };
    const previousWindow = globalThis.window;
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    const detach = attachInput(engine, { canvas, container });
    const key = (event) => {
      const full = {
        target: container,
        preventDefault: vi.fn(),
        stopImmediatePropagation: vi.fn(),
        ...event,
      };
      listeners.keydown(full);
      return full;
    };
    return {
      engine,
      key,
      up: (code) => listeners.keyup({ code }),
      done: () => {
        detach();
        globalThis.window = previousWindow;
      },
    };
  }

  it("pans 80 pixels per press while Space is held, and keeps the arrow from nudging the selection", () => {
    const { engine, key, done } = setup();
    key({ code: "Space", key: " " });
    const before = { ...engine.getViewport() };

    const event = key({ code: "ArrowRight", key: "ArrowRight" });
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopImmediatePropagation).toHaveBeenCalled();
    expect(engine.getViewport().panX).toBe(before.panX - 80); // look right: the board slides left

    key({ code: "ArrowDown", key: "ArrowDown" });
    expect(engine.getViewport().panY).toBe(before.panY - 80);
    key({ code: "ArrowLeft", key: "ArrowLeft" });
    key({ code: "ArrowUp", key: "ArrowUp" });
    expect(engine.getViewport().panX).toBe(before.panX);
    expect(engine.getViewport().panY).toBe(before.panY);
    done();
  });

  it("leaves the arrows alone when Space is not held, and stops after Space is released", () => {
    const { engine, key, up, done } = setup();
    const before = { ...engine.getViewport() };
    const plain = key({ code: "ArrowRight", key: "ArrowRight" });
    expect(plain.stopImmediatePropagation).not.toHaveBeenCalled();
    expect(engine.getViewport()).toEqual(before);

    key({ code: "Space", key: " " });
    up("Space");
    key({ code: "ArrowRight", key: "ArrowRight" });
    expect(engine.getViewport()).toEqual(before);
    done();
  });
});

describe("undo and redo are announced", () => {
  it("reports what was undone and redone", () => {
    const store = new ElementStore();
    const said = [];
    const history = new History({ store, report: (text) => said.push(text) });
    store.apply([{ kind: "create", ...noteElementFor(1) }]);
    history.undo();
    history.redo();
    expect(said).toEqual(["Undid: Add note", "Redid: Add note"]);
  });

  it("says nothing when nothing could be undone", () => {
    const store = new ElementStore([noteElementFor(1)]);
    const said = [];
    const history = new History({ store, report: (text) => said.push(text) });
    store.apply([{ kind: "update", id: idOf(1), patch: { x: 9 } }]);
    store.applyRemote([{ kind: "delete", id: idOf(1) }]);
    history.undo();
    expect(said).toEqual([]);
  });
});

describe("reduced motion for cursors", () => {
  it("jumps straight to the newest position instead of gliding", () => {
    const cursors = new CursorState({ reducedMotion: true });
    cursors.move("u", 0, 0);
    cursors.move("u", 100, 50);
    cursors.step(16);
    expect(cursors.cursors.get("u")).toMatchObject({ x: 100, y: 50 });
  });

  it("can be switched on and off while running", () => {
    const cursors = new CursorState();
    cursors.move("u", 0, 0);
    cursors.move("u", 100, 0);
    cursors.step(16);
    expect(cursors.cursors.get("u").x).toBeLessThan(100); // gliding
    cursors.setReducedMotion(true);
    cursors.step(16);
    expect(cursors.cursors.get("u").x).toBe(100);
  });
});

describe("the shortcuts list", () => {
  it("mentions every tool key and the shortcuts that exist", () => {
    const text = SHORTCUT_GROUPS.flatMap((group) => group.items.flat()).join(" | ");
    for (const tool of TOOLS) expect(text).toContain(tool.key);
    for (const wanted of ["Ctrl or ⌘ + Z", "Shift + E", "Tab", "Space", "?", "\\"]) {
      expect(text).toContain(wanted);
    }
  });
});

describe("an expired session (M13-07)", () => {
  afterEach(() => useAuthStore.setState({ user: null, status: "loading", expired: false }));

  it("is remembered when the login runs out while the app is in use", () => {
    useAuthStore.setState({ user: { id: "u" }, status: "authenticated", expired: false });
    useAuthStore.getState().sessionExpired();
    expect(useAuthStore.getState()).toMatchObject({
      status: "anonymous",
      user: null,
      expired: true,
    });
  });

  it("stays expired when the loss is reported more than once (request and socket)", () => {
    useAuthStore.setState({ user: { id: "u" }, status: "authenticated", expired: false });
    useAuthStore.getState().sessionExpired();
    useAuthStore.getState().sessionExpired();
    expect(useAuthStore.getState().expired).toBe(true);
  });

  it("is not a reason for a dialog when nobody was signed in", () => {
    useAuthStore.setState({ user: null, status: "anonymous", expired: false });
    useAuthStore.getState().sessionExpired();
    expect(useAuthStore.getState().expired).toBe(false);
  });
});
