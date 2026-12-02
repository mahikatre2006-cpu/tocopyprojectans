import { describe, expect, it } from "vitest";
import { newId } from "../../src/features/canvas/ids.js";
import { INK_COLORS } from "../../src/features/canvas/palette.js";
import {
  kindOfElement,
  stylePatchFor,
  styleOfElement,
  visibleStyleFields,
} from "../../src/features/canvas/styleMapping.js";
import { handleAt, handlesFor, resizePatch } from "../../src/features/canvas/tools/resize.js";
import { MIN_DRAG, shapeGeometry, snapAngle } from "../../src/features/canvas/tools/shapeDraft.js";
import { buildStroke, simplifyPoints } from "../../src/features/canvas/tools/simplify.js";
import { elementIdSchema, hexColorSchema } from "@boardly/shared";
import { noteElementFor, rectElement, strokeElement, textElement } from "./helpers.js";

describe("newId", () => {
  it("makes 21 valid, different ids", () => {
    const ids = new Set(Array.from({ length: 500 }, () => newId()));
    expect(ids.size).toBe(500);
    for (const id of ids) {
      expect(id).toHaveLength(21);
      expect(elementIdSchema.safeParse(id).success).toBe(true);
    }
  });
});

describe("palette", () => {
  it("has 12 valid ink colours starting with the default", () => {
    expect(INK_COLORS).toHaveLength(12);
    expect(INK_COLORS[0]).toBe("#F1F5F9");
    for (const color of INK_COLORS) expect(hexColorSchema.safeParse(color).success).toBe(true);
  });
});

describe("simplifyPoints (Ramer-Douglas-Peucker)", () => {
  it("keeps the ends of a straight line and drops everything between", () => {
    const line = [];
    for (let i = 0; i <= 50; i++) line.push(i, 0);
    expect(simplifyPoints(line, 0.5)).toEqual([0, 0, 50, 0]);
  });

  it("keeps a corner", () => {
    const corner = [0, 0, 10, 0, 20, 0, 20, 10, 20, 20];
    expect(simplifyPoints(corner, 0.5)).toEqual([0, 0, 20, 0, 20, 20]);
  });

  it("drops a tiny wobble but keeps a real bump", () => {
    expect(simplifyPoints([0, 0, 5, 0.2, 10, 0], 0.6)).toEqual([0, 0, 10, 0]);
    expect(simplifyPoints([0, 0, 5, 3, 10, 0], 0.6)).toEqual([0, 0, 5, 3, 10, 0]);
  });

  it("leaves one or two points alone", () => {
    expect(simplifyPoints([1, 2], 1)).toEqual([1, 2]);
    expect(simplifyPoints([1, 2, 3, 4], 1)).toEqual([1, 2, 3, 4]);
  });

  it("copes with a very long stroke (no stack overflow)", () => {
    const zigzag = [];
    for (let i = 0; i < 100_000; i++) zigzag.push(i, i % 2 ? 5 : 0);
    expect(simplifyPoints(zigzag, 0.1).length).toBeGreaterThan(0);
  });
});

describe("buildStroke", () => {
  it("measures points from the first one and rounds to 1 decimal", () => {
    const stroke = buildStroke([100.04, 200.06, 110.26, 200.06, 130.31, 240.77], 1, 100);
    expect(stroke.x).toBe(100);
    expect(stroke.y).toBe(200.1);
    expect(stroke.points[0]).toBe(0);
    expect(stroke.points[1]).toBe(0);
    for (const n of stroke.points) expect(Math.round(n * 10) / 10).toBe(n);
  });

  it("makes a dot from a single point", () => {
    expect(buildStroke([5, 6], 1)).toEqual({ x: 5, y: 6, points: [0, 0] });
  });

  it("never returns more points than allowed", () => {
    const wavy = [];
    for (let i = 0; i < 4000; i++) wavy.push(i, Math.sin(i / 3) * 40);
    const stroke = buildStroke(wavy, 1, 300);
    expect(stroke.points.length / 2).toBeLessThanOrEqual(300);
  });

  it("simplifies less when zoomed in (the tolerance is in screen pixels)", () => {
    const bumpy = [];
    for (let i = 0; i < 200; i++) bumpy.push(i, (i % 2) * 0.4);
    expect(buildStroke(bumpy, 1).points.length).toBeLessThan(buildStroke(bumpy, 4).points.length);
  });
});

describe("shapeGeometry", () => {
  const start = { x: 100, y: 100 };

  it("makes a rectangle from any drag direction, always with a positive size", () => {
    expect(shapeGeometry("rect", start, { x: 160, y: 140 })).toEqual({
      x: 100,
      y: 100,
      w: 60,
      h: 40,
    });
    expect(shapeGeometry("rect", start, { x: 40, y: 60 })).toEqual({ x: 40, y: 60, w: 60, h: 40 });
  });

  it("Shift makes a square growing towards the pointer", () => {
    expect(shapeGeometry("rect", start, { x: 160, y: 120 }, { shift: true })).toEqual({
      x: 100,
      y: 100,
      w: 60,
      h: 60,
    });
    expect(shapeGeometry("ellipse", start, { x: 70, y: 120 }, { shift: true })).toEqual({
      x: 70,
      y: 100,
      w: 30,
      h: 30,
    });
  });

  it("a line keeps its start and stores the end relative to it", () => {
    expect(shapeGeometry("line", start, { x: 130, y: 60 })).toEqual({
      x: 100,
      y: 100,
      x2: 30,
      y2: -40,
    });
  });

  it("Shift snaps a line to 15 degrees", () => {
    const { x2, y2 } = shapeGeometry("arrow", start, { x: 200, y: 105 }, { shift: true });
    expect(x2).toBeCloseTo(Math.hypot(100, 5), 0);
    expect(y2).toBeCloseTo(0, 0);
    const diagonal = snapAngle(100, 90); // ~42 degrees -> 45
    expect(Math.atan2(diagonal.dy, diagonal.dx)).toBeCloseTo(Math.PI / 4, 5);
  });

  it("throws away drags smaller than 3 units", () => {
    expect(MIN_DRAG).toBe(3);
    expect(shapeGeometry("rect", start, { x: 102, y: 101 })).toBeNull();
    expect(shapeGeometry("line", start, { x: 101, y: 101 })).toBeNull();
    expect(shapeGeometry("rect", start, { x: 100, y: 110 })).not.toBeNull(); // thin but real
  });

  it("keeps the shape on the board", () => {
    const far = shapeGeometry("rect", { x: 60_000, y: 0 }, { x: 60_100, y: 50 });
    expect(far.x).toBe(50_000);
  });
});

describe("resize handles", () => {
  it("rectangles and notes get eight handles, lines two, text one, strokes none", () => {
    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 60 };
    expect(handlesFor(rectElement(1), bounds)).toHaveLength(8);
    expect(handlesFor(noteElementFor(2), bounds)).toHaveLength(8);
    expect(
      handlesFor(rectElement(3, { kind: "arrow", x2: 50, y2: 10 }), bounds).map((h) => h.id),
    ).toEqual(["start", "end"]);
    expect(handlesFor(textElement(4), bounds).map((h) => h.id)).toEqual(["e"]);
    expect(handlesFor(strokeElement(5), bounds)).toEqual([]);
  });

  it("picks the handle nearest the point within reach", () => {
    const handles = handlesFor(rectElement(1), { minX: 0, minY: 0, maxX: 100, maxY: 60 });
    expect(handleAt(handles, { x: 101, y: 61 }, 10).id).toBe("se");
    expect(handleAt(handles, { x: 50, y: 30 }, 10)).toBeNull();
  });

  it("dragging a corner moves two sides and keeps the opposite corner", () => {
    const patch = resizePatch(rectElement(1), "se", { x: 150, y: 90 });
    expect(patch).toEqual({ x: 0, y: 0, w: 150, h: 90 });
    const north = resizePatch(rectElement(1), "nw", { x: -20, y: -10 });
    expect(north).toEqual({ x: -20, y: -10, w: 120, h: 70 });
  });

  it("never shrinks a rectangle below 10 units, and cannot flip it", () => {
    const patch = resizePatch(rectElement(1), "e", { x: -50, y: 0 });
    expect(patch.w).toBe(10);
    expect(patch.x).toBe(0);
  });

  it("keeps a note between 120 and 600", () => {
    const note = noteElementFor(1); // 200 x 200 at 0, 0
    expect(resizePatch(note, "se", { x: 20, y: 20 })).toMatchObject({ w: 120, h: 120 });
    expect(resizePatch(note, "se", { x: 5000, y: 5000 })).toMatchObject({ w: 600, h: 600 });
  });

  it("moving the end of a line changes only its end; the start handle keeps the end still", () => {
    const arrow = rectElement(1, { kind: "arrow", x: 10, y: 10, x2: 100, y2: 0, w: 0, h: 0 });
    expect(resizePatch(arrow, "end", { x: 60, y: 50 })).toEqual({ x2: 50, y2: 40 });
    expect(resizePatch(arrow, "start", { x: 30, y: 20 })).toEqual({
      x: 30,
      y: 20,
      x2: 80,
      y2: -10,
    });
  });

  it("text can only change its width, at least 20", () => {
    expect(resizePatch(textElement(1), "e", { x: 300, y: 0 })).toEqual({ w: 300 });
    expect(resizePatch(textElement(1), "e", { x: 3, y: 0 })).toEqual({ w: 20 });
    expect(resizePatch(textElement(1), "n", { x: 3, y: 0 })).toBeNull();
  });

  it("strokes cannot be resized", () => {
    expect(resizePatch(strokeElement(1), "se", { x: 1, y: 1 })).toBeNull();
  });
});

describe("style mapping", () => {
  it("shows the right controls per kind", () => {
    expect(visibleStyleFields("pen")).toMatchObject({
      color: true,
      width: true,
      opacity: true,
      fill: false,
    });
    expect(visibleStyleFields("rect")).toMatchObject({ fill: true, opacity: false });
    expect(visibleStyleFields("arrow")).toMatchObject({ fill: false, width: true });
    expect(visibleStyleFields("text")).toMatchObject({ fontSize: true, width: false });
    expect(Object.values(visibleStyleFields("eraser")).some(Boolean)).toBe(false);
  });

  it("names the kind of an element", () => {
    expect(kindOfElement(strokeElement(1))).toBe("pen");
    expect(kindOfElement(rectElement(2, { kind: "ellipse" }))).toBe("ellipse");
    expect(kindOfElement(textElement(3))).toBe("text");
  });

  it("reads an element's style in the panel's own words", () => {
    expect(styleOfElement(rectElement(1))).toEqual({ color: "#13A8FF", width: 4, fill: null });
    expect(styleOfElement(textElement(2))).toEqual({ color: "#F1F5F9", fontSize: 24 });
  });

  it("translates a change into the element's own field names", () => {
    expect(stylePatchFor(strokeElement(1), { color: "#FF6B6B", width: 8 })).toEqual({
      color: "#FF6B6B",
      width: 8,
    });
    expect(stylePatchFor(rectElement(2), { color: "#FF6B6B", width: 8 })).toEqual({
      stroke: "#FF6B6B",
      strokeWidth: 8,
    });
    expect(stylePatchFor(textElement(3), { fontSize: 48 })).toEqual({ fontSize: 48 });
  });

  it("skips fields an element does not have", () => {
    expect(stylePatchFor(textElement(1), { width: 8 })).toBeNull();
    expect(stylePatchFor(strokeElement(1), { fill: "#FFE066" })).toBeNull();
    expect(stylePatchFor(rectElement(1, { kind: "line" }), { fill: "#FFE066" })).toBeNull();
    expect(stylePatchFor(rectElement(1), { fill: "#FFE066" })).toEqual({ fill: "#FFE066" });
  });
});
