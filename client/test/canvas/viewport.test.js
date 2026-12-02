import { describe, expect, it } from "vitest";
import {
  clampViewport,
  clampZoom,
  createViewport,
  fitToRect,
  panBy,
  screenToWorld,
  visibleWorldRect,
  worldToScreen,
  zoomAt,
  zoomTo,
} from "../../src/features/canvas/engine/viewport.js";

const SIZE = { width: 1000, height: 600 };
const close = (actual, expected) => expect(actual).toBeCloseTo(expected, 6);

describe("coordinates", () => {
  it("converts between screen and world and back", () => {
    const viewport = createViewport(120, -40, 2.5);
    const world = { x: 33.3, y: -71.9 };

    const back = screenToWorld(viewport, worldToScreen(viewport, world));

    close(back.x, world.x);
    close(back.y, world.y);
  });

  it("maps the origin to the pan offset, and scales by the zoom", () => {
    const viewport = createViewport(100, 50, 2);
    expect(worldToScreen(viewport, { x: 0, y: 0 })).toEqual({ x: 100, y: 50 });
    expect(worldToScreen(viewport, { x: 10, y: 10 })).toEqual({ x: 120, y: 70 });
  });

  it("reports the visible part of the board", () => {
    const rect = visibleWorldRect(createViewport(500, 300, 2), SIZE);
    expect(rect).toEqual({ minX: -250, minY: -150, maxX: 250, maxY: 150 });
  });
});

describe("zoomAt", () => {
  it("keeps the board point under the cursor exactly where it was (the key promise)", () => {
    const viewport = createViewport(80, 30, 1);
    const cursor = { x: 640, y: 210 };
    const under = screenToWorld(viewport, cursor);

    for (const factor of [1.25, 0.8, 2, 0.5, 1.1]) {
      const zoomed = zoomAt(viewport, cursor, factor, SIZE);
      const after = worldToScreen(zoomed, under);
      close(after.x, cursor.x);
      close(after.y, cursor.y);
    }
  });

  it("zooms in and out by the factor", () => {
    expect(zoomAt(createViewport(0, 0, 1), { x: 0, y: 0 }, 2, SIZE).zoom).toBe(2);
    expect(zoomAt(createViewport(0, 0, 1), { x: 0, y: 0 }, 0.5, SIZE).zoom).toBe(0.5);
  });

  it("never goes beyond 10 % and 400 %", () => {
    expect(zoomAt(createViewport(0, 0, 3.9), { x: 0, y: 0 }, 10, SIZE).zoom).toBe(4);
    expect(zoomAt(createViewport(0, 0, 0.11), { x: 0, y: 0 }, 0.01, SIZE).zoom).toBe(0.1);
    expect(clampZoom(100)).toBe(4);
    expect(clampZoom(0.0001)).toBe(0.1);
  });

  it("returns the very same viewport when the zoom cannot change (nothing to redraw)", () => {
    const atMax = createViewport(0, 0, 4);
    expect(zoomAt(atMax, { x: 5, y: 5 }, 2, SIZE)).toBe(atMax);
  });

  it("zoomTo jumps to an exact level around a point", () => {
    const viewport = createViewport(10, 10, 0.5);
    const cursor = { x: 300, y: 200 };
    const under = screenToWorld(viewport, cursor);

    const result = zoomTo(viewport, 1, cursor, SIZE);

    expect(result.zoom).toBe(1);
    close(worldToScreen(result, under).x, cursor.x);
  });
});

describe("panBy and the board limits", () => {
  it("slides the view by the given pixels", () => {
    expect(panBy(createViewport(10, 20, 1), 5, -5, SIZE)).toEqual({ panX: 15, panY: 15, zoom: 1 });
  });

  it("does not let the middle of the screen leave the +-50 000 board limits", () => {
    // Drag the board far to the right so the screen centre would be at world x = -80 000.
    const viewport = panBy(createViewport(500, 300, 1), 80_500, 0, SIZE);
    const centre = screenToWorld(viewport, { x: SIZE.width / 2, y: SIZE.height / 2 });

    expect(centre.x).toBe(-50_000);
  });

  it("leaves a viewport alone when it is already inside the limits", () => {
    const viewport = createViewport(500, 300, 1);
    expect(clampViewport(viewport, SIZE)).toBe(viewport);
    expect(clampViewport(viewport, undefined)).toBe(viewport);
  });
});

describe("fitToRect", () => {
  it("centres the rectangle and shows all of it with padding", () => {
    const rect = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 };
    const viewport = fitToRect(rect, SIZE);

    const topLeft = worldToScreen(viewport, { x: rect.minX, y: rect.minY });
    const bottomRight = worldToScreen(viewport, { x: rect.maxX, y: rect.maxY });
    expect(topLeft.x).toBeGreaterThanOrEqual(0);
    expect(topLeft.y).toBeGreaterThanOrEqual(0);
    expect(bottomRight.x).toBeLessThanOrEqual(SIZE.width);
    expect(bottomRight.y).toBeLessThanOrEqual(SIZE.height);
    close((topLeft.x + bottomRight.x) / 2, SIZE.width / 2); // centred
    close((topLeft.y + bottomRight.y) / 2, SIZE.height / 2);
  });

  it("does not blow a tiny drawing up past 100 %", () => {
    const viewport = fitToRect({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, SIZE);
    expect(viewport.zoom).toBe(1);
  });

  it("zooms out for content larger than the screen", () => {
    const viewport = fitToRect({ minX: 0, minY: 0, maxX: 20_000, maxY: 12_000 }, SIZE);
    expect(viewport.zoom).toBeLessThan(0.1 + 0.05);
    expect(viewport.zoom).toBeGreaterThanOrEqual(0.1);
  });

  it("copes with a zero-size rectangle (a single point)", () => {
    const viewport = fitToRect({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, SIZE);
    expect(Number.isFinite(viewport.zoom)).toBe(true);
    expect(Number.isFinite(viewport.panX)).toBe(true);
  });
});
