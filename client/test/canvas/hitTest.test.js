import { describe, expect, it } from "vitest";
import { hitTestElement, pickTopmost } from "../../src/features/canvas/engine/hitTest.js";

const measure = () => ({ width: 100, height: 26 }); // every text element is 100 x 26
const TOL = 6;
const hit = (element, x, y, tolerance = TOL) =>
  hitTestElement(element, { x, y }, tolerance, measure);

const stroke = (points, extra = {}) => ({
  id: "s",
  type: "stroke",
  z: 1,
  data: { x: 0, y: 0, points, width: 4, color: "#fff", ...extra },
});
const shape = (data, z = 1) => ({
  id: `shape-${z}`,
  type: "shape",
  z,
  data: { strokeWidth: 2, fill: null, ...data },
});

describe("strokes", () => {
  const line = stroke([0, 0, 100, 0]);

  it("hits on the line and within the tolerance, misses beyond it", () => {
    expect(hit(line, 50, 0)).toBe(true);
    expect(hit(line, 50, 7)).toBe(true); // half width 2 + tolerance 6 = 8
    expect(hit(line, 50, 9)).toBe(false);
  });

  it("hits near the ends but not far past them", () => {
    expect(hit(line, -5, 0)).toBe(true);
    expect(hit(line, 105, 0)).toBe(true);
    expect(hit(line, 120, 0)).toBe(false);
  });

  it("follows a stroke that has been moved", () => {
    const moved = stroke([0, 0, 100, 0], { x: 500, y: 300 });
    expect(hit(moved, 550, 300)).toBe(true);
    expect(hit(moved, 50, 0)).toBe(false);
  });

  it("a thick stroke is easier to hit", () => {
    const thick = stroke([0, 0, 100, 0], { width: 24 });
    expect(hit(thick, 50, 17)).toBe(true); // 12 + 6 = 18
  });

  it("a single tap (a dot) can be hit", () => {
    expect(hit(stroke([10, 10]), 12, 11)).toBe(true);
    expect(hit(stroke([10, 10]), 40, 40)).toBe(false);
  });
});

describe("rectangles", () => {
  const empty = shape({ kind: "rect", x: 100, y: 100, w: 200, h: 100 });
  const filled = shape({ kind: "rect", x: 100, y: 100, w: 200, h: 100, fill: "#A8EFCF" });

  it("an empty rectangle is hit on its outline but not in the hollow middle", () => {
    expect(hit(empty, 100, 150)).toBe(true); // left edge
    expect(hit(empty, 200, 100)).toBe(true); // top edge
    expect(hit(empty, 96, 150)).toBe(true); // just outside, within tolerance
    expect(hit(empty, 200, 150)).toBe(false); // the middle
    expect(hit(empty, 50, 50)).toBe(false); // far away
  });

  it("a filled rectangle is hit anywhere inside", () => {
    expect(hit(filled, 200, 150)).toBe(true);
    expect(hit(filled, 50, 50)).toBe(false);
  });

  it("works when the rectangle was dragged up-left (negative size)", () => {
    const flipped = shape({ kind: "rect", x: 300, y: 200, w: -200, h: -100, fill: "#fff" });
    expect(hit(flipped, 200, 150)).toBe(true);
  });
});

describe("ellipses", () => {
  const empty = shape({ kind: "ellipse", x: 0, y: 0, w: 200, h: 100 });
  const filled = shape({ kind: "ellipse", x: 0, y: 0, w: 200, h: 100, fill: "#fff" });

  it("an empty ellipse is hit on its outline only", () => {
    expect(hit(empty, 0, 50)).toBe(true); // far left point of the outline
    expect(hit(empty, 100, 0)).toBe(true); // top
    expect(hit(empty, 100, 50)).toBe(false); // the centre
    expect(hit(empty, 300, 50)).toBe(false);
  });

  it("a filled ellipse is hit inside, but not in the corner of its bounding box", () => {
    expect(hit(filled, 100, 50)).toBe(true);
    expect(hit(filled, 5, 5)).toBe(false); // inside the box, outside the ellipse
  });

  it("a flat ellipse behaves like a line", () => {
    const flat = shape({ kind: "ellipse", x: 0, y: 0, w: 100, h: 0 });
    expect(hit(flat, 50, 3)).toBe(true);
    expect(hit(flat, 50, 30)).toBe(false);
  });
});

describe("lines and arrows", () => {
  const arrow = shape({ kind: "arrow", x: 0, y: 0, x2: 100, y2: 100, strokeWidth: 4 });

  it("hits along the line within the tolerance", () => {
    expect(hit(arrow, 50, 50)).toBe(true);
    expect(hit(arrow, 50, 58)).toBe(true); // ~5.7 away from the diagonal
    expect(hit(arrow, 50, 80)).toBe(false);
  });
});

describe("text and notes", () => {
  const note = { id: "n", type: "note", z: 1, data: { x: 100, y: 100, w: 200, h: 150 } };
  const text = { id: "t", type: "text", z: 1, data: { x: 100, y: 100 } };

  it("a note is hit anywhere inside its rectangle, with no extra reach", () => {
    expect(hit(note, 150, 150)).toBe(true);
    expect(hit(note, 99, 150)).toBe(false);
  });

  it("text uses its measured box plus the tolerance (its box is tight)", () => {
    expect(hit(text, 150, 110)).toBe(true);
    expect(hit(text, 97, 110)).toBe(true); // 3 left of the box, within tolerance
    expect(hit(text, 150, 140)).toBe(false);
  });
});

describe("unknown elements", () => {
  it("are never hit", () => {
    expect(hit({ type: "hologram", data: {} }, 0, 0)).toBe(false);
  });
});

describe("pickTopmost", () => {
  const under = shape({ kind: "rect", x: 0, y: 0, w: 100, h: 100, fill: "#111" }, 1);
  const over = shape({ kind: "rect", x: 50, y: 50, w: 100, h: 100, fill: "#222" }, 5);

  it("returns the element drawn last (highest z) among those under the point", () => {
    expect(pickTopmost([under, over], { x: 75, y: 75 }, TOL, measure)).toBe(over);
    expect(pickTopmost([over, under], { x: 75, y: 75 }, TOL, measure)).toBe(over); // order does not matter
  });

  it("returns the only element that is actually hit", () => {
    expect(pickTopmost([under, over], { x: 10, y: 10 }, TOL, measure)).toBe(under);
  });

  it("returns null when nothing is hit or the list is empty", () => {
    expect(pickTopmost([under, over], { x: 900, y: 900 }, TOL, measure)).toBeNull();
    expect(pickTopmost([], { x: 0, y: 0 }, TOL, measure)).toBeNull();
  });

  it("breaks a tie on z by id, the same way drawing order does", () => {
    const a = { ...shape({ kind: "rect", x: 0, y: 0, w: 50, h: 50, fill: "#1" }, 3), id: "a" };
    const b = { ...shape({ kind: "rect", x: 0, y: 0, w: 50, h: 50, fill: "#2" }, 3), id: "b" };
    expect(pickTopmost([a, b], { x: 10, y: 10 }, TOL, measure)).toBe(b);
  });
});
