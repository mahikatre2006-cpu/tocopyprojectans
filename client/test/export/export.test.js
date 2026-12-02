import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EMPTY_BOARD_SIZE,
  EXPORT_MAX_PIXELS,
  EXPORT_MAX_SIDE,
  EXPORT_PADDING,
  downloadBlob,
  exportBoardPng,
  exportFilename,
  planExport,
  renderExport,
} from "../../src/features/canvas/export/exportPng.js";
import { TextLayout } from "../../src/features/canvas/engine/textLayout.js";
import { idOf, makeBoard, noteElementFor, rectElement, strokeElement } from "../canvas/helpers.js";

let board;
afterEach(() => board?.controller.destroy());

const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });

describe("planExport", () => {
  it("adds 32 units of padding on every side and draws at twice the screen size", () => {
    const plan = planExport(box(100, 50, 400, 250));
    expect(plan).toMatchObject({ empty: false, x: 68, y: 18, width: 364, height: 264, scale: 2 });
    expect(plan.pixelWidth).toBe(728);
    expect(plan.pixelHeight).toBe(528);
    expect(EXPORT_PADDING).toBe(32);
  });

  it("gives an empty board a blank 1200 x 800 image, centred on the origin, at normal size", () => {
    const plan = planExport(null);
    expect(plan).toMatchObject({ empty: true, scale: 1, pixelWidth: 1200, pixelHeight: 800 });
    expect(plan.x).toBe(-600);
    expect(plan.y).toBe(-400);
    expect(EMPTY_BOARD_SIZE).toEqual({ width: 1200, height: 800 });
  });

  it("gives something with no size (a single dot) a small image around it", () => {
    const plan = planExport(box(10, 10, 10, 10));
    expect(plan.width).toBe(64);
    expect(plan.pixelWidth).toBe(128);
  });

  it("draws a huge board smaller so its longest side is at most 8192 pixels", () => {
    const plan = planExport(box(0, 0, 40_000, 1_000));
    expect(Math.max(plan.pixelWidth, plan.pixelHeight)).toBeLessThanOrEqual(EXPORT_MAX_SIDE);
    expect(plan.pixelWidth).toBeGreaterThan(8_000);
    expect(plan.scale).toBeLessThan(2);
  });

  it("also keeps the total size within what Safari allows (16.7 million pixels)", () => {
    const plan = planExport(box(0, 0, 20_000, 20_000)); // square: the side limit alone allows 67 M
    expect(plan.pixelWidth * plan.pixelHeight).toBeLessThanOrEqual(EXPORT_MAX_PIXELS);
    expect(plan.pixelWidth).toBeGreaterThan(3_000);
  });

  it("never makes an image smaller than one pixel, however large the board", () => {
    const plan = planExport(box(-50_000, -50_000, 50_000, 50_000));
    expect(plan.pixelWidth).toBeGreaterThanOrEqual(1);
    expect(plan.pixelHeight).toBeGreaterThanOrEqual(1);
  });

  it("keeps the proportions of a very wide board", () => {
    const plan = planExport(box(0, 0, 100_000, 100));
    expect(plan.pixelWidth / plan.pixelHeight).toBeGreaterThan(500);
  });
});

/** A 2D context that records what is done to it, in order. */
function recordingContext() {
  const calls = [];
  const ctx = new Proxy(
    {},
    {
      get(target, name) {
        if (name === "calls") return calls;
        if (name in target) return target[name];
        return (...args) => calls.push([name, ...args]);
      },
      set(target, name, value) {
        target[name] = value;
        if (name === "fillStyle" || name === "globalAlpha") calls.push([`set ${name}`, value]);
        return true;
      },
    },
  );
  return ctx;
}

describe("renderExport", () => {
  const plan = planExport(box(100, 50, 400, 250)); // x 68, y 18, scale 2, 728 x 528 px

  it("maps the board to the image: scale, then move the top-left corner to the origin", () => {
    const ctx = recordingContext();
    renderExport({ ctx, elements: [], plan, background: "#000000", layout: {} });
    const transforms = ctx.calls.filter(([name]) => name === "setTransform");
    expect(transforms.at(-1)).toEqual(["setTransform", 2, 0, 0, 2, -136, -36]);
    // A world point (68, 18) - the plan's corner - lands on pixel (0, 0).
    expect(68 * 2 - 136).toBe(0);
  });

  it("fills the background in pixels, before drawing anything", () => {
    const ctx = recordingContext();
    const order = [];
    renderExport({
      ctx,
      elements: [rectElement(1)],
      plan,
      background: "#000000",
      layout: {},
      draw: () => order.push("element"),
    });
    const fill = ctx.calls.findIndex(([name]) => name === "fillRect");
    expect(ctx.calls[fill]).toEqual(["fillRect", 0, 0, 728, 528]);
    expect(
      ctx.calls.find(([name, value]) => name === "set fillStyle" && value === "#000000"),
    ).toBeTruthy();
    expect(order).toEqual(["element"]);
  });

  it("leaves the background transparent when asked: it clears instead of filling", () => {
    const ctx = recordingContext();
    renderExport({ ctx, elements: [], plan, background: null, layout: {} });
    expect(ctx.calls.some(([name]) => name === "fillRect")).toBe(false);
    expect(ctx.calls.some(([name]) => name === "clearRect")).toBe(true);
  });

  it("draws elements bottom to top (z order, ties by id) with the export scale as the zoom", () => {
    const ctx = recordingContext();
    const drawn = [];
    const layout = { measure: true };
    renderExport({
      ctx,
      elements: [
        { ...rectElement(3), z: 3 },
        { ...rectElement(1), z: 1 },
        { ...rectElement(2), z: 2 },
      ],
      plan,
      background: null,
      layout,
      draw: (_ctx, element, view) => drawn.push([element.id, view.zoom, view.layout, view.alpha]),
    });
    expect(drawn).toEqual([
      [idOf(1), 2, layout, 1],
      [idOf(2), 2, layout, 1],
      [idOf(3), 2, layout, 1],
    ]);
  });

  it("does not change the list it was given", () => {
    const elements = [
      { ...rectElement(2), z: 2 },
      { ...rectElement(1), z: 1 },
    ];
    renderExport({
      ctx: recordingContext(),
      elements,
      plan,
      background: null,
      layout: {},
      draw() {},
    });
    expect(elements.map((e) => e.id)).toEqual([idOf(2), idOf(1)]);
  });

  it("draws with the real renderers without error (strokes, shapes, notes)", () => {
    const ctx = recordingContext();
    ctx.measureText = (text) => ({ width: String(text).length * 8 });
    const layout = new TextLayout(ctx); // the real text layout, measuring with the fake context
    expect(() =>
      renderExport({
        ctx,
        elements: [strokeElement(1), rectElement(2), noteElementFor(3)],
        plan,
        background: "#000000",
        layout,
      }),
    ).not.toThrow();
    expect(ctx.calls.some(([name]) => name === "stroke" || name === "fillRect")).toBe(true);
  });
});

describe("exportFilename", () => {
  const when = new Date(2026, 9, 9, 13, 5); // 9 October 2026, 13:05 local time

  it("is boardly-<slug>-<date>-<time>.png", () => {
    expect(exportFilename("Sprint planning", when)).toBe(
      "boardly-sprint-planning-20261009-1305.png",
    );
  });

  it("makes the name safe: lower case, accents removed, symbols and spaces become single dashes", () => {
    expect(exportFilename("  Café & Crème!!  ", when)).toBe("boardly-cafe-creme-20261009-1305.png");
    expect(exportFilename("a/b\\c:d*e", when)).toBe("boardly-a-b-c-d-e-20261009-1305.png");
  });

  it("falls back to 'board' when nothing usable is left", () => {
    expect(exportFilename("", when)).toBe("boardly-board-20261009-1305.png");
    expect(exportFilename("😀😀", when)).toBe("boardly-board-20261009-1305.png");
    expect(exportFilename(undefined, when)).toBe("boardly-board-20261009-1305.png");
  });

  it("keeps long names to 40 characters without a trailing dash", () => {
    const name = exportFilename("x".repeat(30) + " " + "y".repeat(30), when);
    const slug = name.replace(/^boardly-/, "").replace(/-\d{8}-\d{4}\.png$/, "");
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("downloadBlob", () => {
  it("clicks a download link, then lets go of the temporary address", () => {
    const link = { click: vi.fn(), remove: vi.fn() };
    const doc = { createElement: vi.fn(() => link), body: { appendChild: vi.fn() } };
    const urls = { createObjectURL: vi.fn(() => "blob:abc"), revokeObjectURL: vi.fn() };
    const later = [];
    downloadBlob("BLOB", "x.png", { doc, urls, wait: (fn, ms) => later.push([fn, ms]) });

    expect(link).toMatchObject({ href: "blob:abc", download: "x.png" });
    expect(link.click).toHaveBeenCalled();
    expect(link.remove).toHaveBeenCalled();
    expect(urls.revokeObjectURL).not.toHaveBeenCalled(); // not yet: the download is starting
    later[0][0]();
    expect(urls.revokeObjectURL).toHaveBeenCalledWith("blob:abc");
  });
});

describe("exportBoardPng", () => {
  function environment({ blob = "PNG", context = recordingContext() } = {}) {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toBlob: (done, type) => done(blob === "PNG" ? { type } : blob),
    };
    const steps = [];
    return {
      canvas,
      context,
      steps,
      options: {
        createCanvas: () => canvas,
        fontsReady: async () => steps.push("fonts"),
        download: vi.fn((file, name) => steps.push(`download ${name}`) && file),
        now: () => new Date(2026, 9, 9, 13, 5),
        layout: { layout: () => ({ lines: [], lineHeight: 1, width: 1, height: 1 }) },
        boardName: "My board",
      },
    };
  }

  it("makes an image the size of the plan, downloads it under the right name, and reports it", async () => {
    const env = environment();
    const result = await exportBoardPng({
      ...env.options,
      elements: [rectElement(1)],
      bounds: box(0, 0, 100, 60),
    });
    expect(env.canvas).toMatchObject({ width: 328, height: 248 }); // (100+64)*2, (60+64)*2
    expect(env.options.download).toHaveBeenCalledWith(
      { type: "image/png" },
      "boardly-my-board-20261009-1305.png",
    );
    expect(result).toEqual({
      filename: "boardly-my-board-20261009-1305.png",
      empty: false,
      pixelWidth: 328,
      pixelHeight: 248,
      scaledDown: false,
    });
  });

  it("waits for the fonts before drawing (so text matches the screen)", async () => {
    const env = environment();
    env.options.fontsReady = async () => {
      await Promise.resolve();
      env.steps.push("fonts");
      expect(env.context.calls).toHaveLength(0); // nothing drawn yet
    };
    await exportBoardPng({ ...env.options, elements: [], bounds: null });
    expect(env.steps[0]).toBe("fonts");
  });

  it("exports an empty board as a blank 1200 x 800 image and says so", async () => {
    const env = environment();
    const result = await exportBoardPng({ ...env.options, elements: [], bounds: null });
    expect(result).toMatchObject({
      empty: true,
      pixelWidth: 1200,
      pixelHeight: 800,
      scaledDown: false,
    });
  });

  it("fills the dark background by default and leaves it out when transparent", async () => {
    const dark = environment();
    await exportBoardPng({ ...dark.options, elements: [], bounds: null });
    expect(dark.context.calls.some(([name]) => name === "fillRect")).toBe(true);

    const clear = environment();
    await exportBoardPng({ ...clear.options, elements: [], bounds: null, transparent: true });
    expect(clear.context.calls.some(([name]) => name === "fillRect")).toBe(false);
  });

  it("reports that a very large board was made smaller", async () => {
    const env = environment();
    const result = await exportBoardPng({
      ...env.options,
      elements: [],
      bounds: box(0, 0, 50_000, 50_000),
    });
    expect(result.scaledDown).toBe(true);
    expect(result.pixelWidth * result.pixelHeight).toBeLessThanOrEqual(EXPORT_MAX_PIXELS);
  });

  it("fails clearly when the browser cannot make the image, and downloads nothing", async () => {
    const noBlob = environment({ blob: null });
    await expect(exportBoardPng({ ...noBlob.options, elements: [], bounds: null })).rejects.toThrow(
      /No image/,
    );
    expect(noBlob.options.download).not.toHaveBeenCalled();

    const noContext = environment();
    noContext.canvas.getContext = () => null;
    await expect(
      exportBoardPng({ ...noContext.options, elements: [], bounds: null }),
    ).rejects.toThrow(/could not create/);
  });
});

describe("the keyboard shortcut", () => {
  it("Ctrl/Cmd+Shift+E exports, for editors and for viewers alike", () => {
    const onExport = vi.fn();
    for (const canEdit of [true, false]) {
      board = makeBoard({ canEdit, onExport });
      const event = board.press("e", { ctrlKey: true, shiftKey: true });
      expect(event.preventDefault).toHaveBeenCalled();
      board.controller.destroy();
    }
    board = makeBoard({ onExport });
    board.press("E", { metaKey: true, shiftKey: true });
    expect(onExport).toHaveBeenCalledTimes(3);
  });

  it("does not export on a plain E (that is the eraser) or Ctrl+E without Shift", () => {
    const onExport = vi.fn();
    board = makeBoard({ onExport });
    board.press("e");
    expect(board.ui().activeTool).toBe("eraser");
    board.press("e", { ctrlKey: true });
    expect(onExport).not.toHaveBeenCalled();
  });
});
