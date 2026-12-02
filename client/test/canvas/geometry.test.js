import { describe, expect, it } from "vitest";
import {
  boundsOfElement,
  compareElements,
  distanceToPolyline,
  distanceToSegment,
  expandRect,
  normalizedBox,
  pointInRect,
  rectsIntersect,
  unionRects,
} from "../../src/features/canvas/engine/geometry.js";

describe("rectangles", () => {
  const a = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

  it("detects overlap, including touching edges", () => {
    expect(rectsIntersect(a, { minX: 5, minY: 5, maxX: 15, maxY: 15 })).toBe(true);
    expect(rectsIntersect(a, { minX: 10, minY: 0, maxX: 20, maxY: 10 })).toBe(true);
    expect(rectsIntersect(a, { minX: 11, minY: 0, maxX: 20, maxY: 10 })).toBe(false);
    expect(rectsIntersect(a, { minX: -5, minY: 20, maxX: 5, maxY: 30 })).toBe(false);
  });

  it("joins two rectangles, and copes with a missing one", () => {
    expect(unionRects(a, { minX: -5, minY: 3, maxX: 4, maxY: 20 })).toEqual({
      minX: -5,
      minY: 0,
      maxX: 10,
      maxY: 20,
    });
    expect(unionRects(null, a)).toBe(a);
    expect(unionRects(a, null)).toBe(a);
    expect(unionRects(null, null)).toBeNull();
  });

  it("grows a rectangle and tests points", () => {
    expect(expandRect(a, 2)).toEqual({ minX: -2, minY: -2, maxX: 12, maxY: 12 });
    expect(pointInRect({ x: 10, y: 0 }, a)).toBe(true);
    expect(pointInRect({ x: 10.1, y: 0 }, a)).toBe(false);
  });
});

describe("distances", () => {
  it("distanceToSegment: perpendicular, beyond the ends, and a degenerate segment", () => {
    expect(distanceToSegment(5, 3, 0, 0, 10, 0)).toBe(3); // above the middle
    expect(distanceToSegment(-4, 3, 0, 0, 10, 0)).toBe(5); // beyond the start: 3-4-5 triangle
    expect(distanceToSegment(14, 3, 0, 0, 10, 0)).toBe(5); // beyond the end
    expect(distanceToSegment(3, 4, 0, 0, 0, 0)).toBe(5); // zero-length segment is a point
  });

  it("distanceToPolyline works on the flat [x, y, ...] list with an offset", () => {
    const points = [0, 0, 10, 0, 10, 10]; // an "L"
    expect(distanceToPolyline(points, 0, 0, 5, 2)).toBe(2);
    expect(distanceToPolyline(points, 0, 0, 12, 5)).toBe(2);
    expect(distanceToPolyline(points, 100, 50, 105, 52)).toBe(2); // same shape moved by (100, 50)
  });

  it("distanceToPolyline: a single point, and no points", () => {
    expect(distanceToPolyline([3, 4], 0, 0, 0, 0)).toBe(5);
    expect(distanceToPolyline([], 0, 0, 0, 0)).toBe(Infinity);
  });
});

describe("normalizedBox", () => {
  it("turns negative sizes (dragged up-left) into a normal box", () => {
    expect(normalizedBox({ x: 100, y: 100, w: -40, h: -30 })).toEqual({
      x: 60,
      y: 70,
      w: 40,
      h: 30,
    });
    expect(normalizedBox({ x: 1, y: 2, w: 3, h: 4 })).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });
});

describe("boundsOfElement", () => {
  const measure = () => ({ width: 80, height: 26 });

  it("stroke: the points' box moved by the origin, plus half the line width", () => {
    const stroke = {
      id: "s",
      type: "stroke",
      z: 1,
      data: { x: 100, y: 50, points: [0, 0, 20, 10, -5, 30], width: 4, color: "#fff" },
    };
    expect(boundsOfElement(stroke, measure)).toEqual({ minX: 93, minY: 48, maxX: 122, maxY: 82 });
  });

  it("stroke without points has no bounds (nothing to draw)", () => {
    expect(
      boundsOfElement({ type: "stroke", data: { x: 0, y: 0, points: [], width: 2 } }, measure),
    ).toBeNull();
  });

  it("rectangle and ellipse: the normalised box plus half the stroke", () => {
    const rect = {
      type: "shape",
      data: { kind: "rect", x: 100, y: 100, w: -40, h: 30, strokeWidth: 4 },
    };
    expect(boundsOfElement(rect, measure)).toEqual({ minX: 58, minY: 98, maxX: 102, maxY: 132 });
    const ellipse = {
      type: "shape",
      data: { kind: "ellipse", x: 0, y: 0, w: 10, h: 10, strokeWidth: 2 },
    };
    expect(boundsOfElement(ellipse, measure)).toEqual({ minX: -1, minY: -1, maxX: 11, maxY: 11 });
  });

  it("line and arrow: the end points; an arrow leaves room for its head", () => {
    const line = {
      type: "shape",
      data: { kind: "line", x: 10, y: 10, x2: 30, y2: -20, strokeWidth: 2 },
    };
    expect(boundsOfElement(line, measure)).toEqual({ minX: 9, minY: -11, maxX: 41, maxY: 11 });
    const arrow = {
      type: "shape",
      data: { kind: "arrow", x: 10, y: 10, x2: 30, y2: -20, strokeWidth: 2 },
    };
    expect(boundsOfElement(arrow, measure)).toEqual({ minX: -1, minY: -21, maxX: 51, maxY: 21 });
  });

  it("note: exactly its rectangle", () => {
    const note = { type: "note", data: { x: 5, y: 6, w: 200, h: 150 } };
    expect(boundsOfElement(note, measure)).toEqual({ minX: 5, minY: 6, maxX: 205, maxY: 156 });
  });

  it("text: starts at its position and uses the measured size", () => {
    expect(boundsOfElement({ type: "text", data: { x: 10, y: 20 } }, measure)).toEqual({
      minX: 10,
      minY: 20,
      maxX: 90,
      maxY: 46,
    });
  });

  it("an unknown kind of element has no bounds instead of crashing", () => {
    expect(boundsOfElement({ type: "hologram", data: {} }, measure)).toBeNull();
  });
});

describe("compareElements (drawing order)", () => {
  it("orders by z, then by id, so every screen draws the same order", () => {
    const list = [
      { id: "b", z: 2 },
      { id: "c", z: 1 },
      { id: "a", z: 2 },
    ].sort(compareElements);
    expect(list.map((e) => e.id)).toEqual(["c", "a", "b"]);
  });
});
