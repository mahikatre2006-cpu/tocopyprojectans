import { describe, expect, it } from "vitest";
import {
  elementIdSchema,
  elementSchema,
  hexColorSchema,
  NOTE_COLORS,
  NOTE_DEFAULT_FONT_SIZE,
  NOTE_DEFAULT_SIZE,
  noteDataSchema,
  opSchema,
  patchSchema,
  shapeDataSchema,
  strokeDataSchema,
  textDataSchema,
} from "../src/index.js";

const ID = "abcDEF123_-xyz456";

const stroke = (overrides = {}) => ({
  x: 10,
  y: 20,
  points: [0, 0, 5, 5, 10, 0],
  color: "#F1F5F9",
  width: 4,
  ...overrides,
});
const shape = (overrides = {}) => ({
  kind: "rect",
  x: 0,
  y: 0,
  w: 100,
  h: 50,
  stroke: "#13A8FF",
  strokeWidth: 3,
  ...overrides,
});
const ok = (schema, value) => schema.safeParse(value).success;

describe("colours and ids", () => {
  it("accepts #RRGGBB only", () => {
    for (const good of ["#000000", "#F1F5F9", "#a8efcf"])
      expect(ok(hexColorSchema, good)).toBe(true);
    for (const bad of ["#FFF", "F1F5F9", "#GGGGGG", "red", "#F1F5F9AA", "", 123, null]) {
      expect(ok(hexColorSchema, bad)).toBe(false);
    }
  });

  it("accepts 8-40 URL-safe characters as an id", () => {
    expect(ok(elementIdSchema, ID)).toBe(true);
    for (const bad of [
      "short",
      "has space 12345",
      "../../etc/passwd",
      "x".repeat(41),
      "id$with%chars",
      "",
    ]) {
      expect(ok(elementIdSchema, bad)).toBe(false);
    }
  });
});

describe("stroke", () => {
  it("accepts a normal stroke and fills in full opacity", () => {
    expect(strokeDataSchema.parse(stroke()).opacity).toBe(1);
  });

  it("accepts a single dot", () => {
    expect(ok(strokeDataSchema, stroke({ points: [0, 0] }))).toBe(true);
  });

  it("rejects missing, odd-length or too many points", () => {
    expect(ok(strokeDataSchema, stroke({ points: [] }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ points: [1, 2, 3] }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ points: new Array(10_000).fill(1) }))).toBe(true); // 5 000 points
    expect(ok(strokeDataSchema, stroke({ points: new Array(10_002).fill(1) }))).toBe(false);
  });

  it("rejects NaN, Infinity and positions outside the board", () => {
    expect(ok(strokeDataSchema, stroke({ points: [0, NaN] }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ points: [0, Infinity] }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ x: 50_001 }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ y: -50_001 }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ x: 50_000, y: -50_000 }))).toBe(true);
  });

  it("limits the line width to 1-24 and the opacity to 5-100 %", () => {
    expect(ok(strokeDataSchema, stroke({ width: 0.5 }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ width: 25 }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ width: 24 }))).toBe(true);
    expect(ok(strokeDataSchema, stroke({ opacity: 0 }))).toBe(false);
    expect(ok(strokeDataSchema, stroke({ opacity: 1.1 }))).toBe(false);
  });

  it("rejects a bad colour", () => {
    expect(ok(strokeDataSchema, stroke({ color: "javascript:alert(1)" }))).toBe(false);
  });

  it("drops fields it does not know", () => {
    const parsed = strokeDataSchema.parse(stroke({ evil: "<script>", owner: "x" }));
    expect(parsed).not.toHaveProperty("evil");
    expect(parsed).not.toHaveProperty("owner");
  });
});

describe("shape", () => {
  it("accepts each kind and fills in defaults", () => {
    for (const kind of ["rect", "ellipse", "line", "arrow"]) {
      expect(ok(shapeDataSchema, shape({ kind }))).toBe(true);
    }
    const parsed = shapeDataSchema.parse({
      kind: "line",
      x: 0,
      y: 0,
      x2: 10,
      y2: 10,
      stroke: "#fff000",
      strokeWidth: 2,
    });
    expect(parsed).toMatchObject({ w: 0, h: 0, fill: null });
  });

  it("accepts a fill colour or null, rejects a bad one", () => {
    expect(ok(shapeDataSchema, shape({ fill: "#A8EFCF" }))).toBe(true);
    expect(ok(shapeDataSchema, shape({ fill: null }))).toBe(true);
    expect(ok(shapeDataSchema, shape({ fill: "green" }))).toBe(false);
  });

  it("rejects an unknown kind", () => {
    expect(ok(shapeDataSchema, shape({ kind: "triangle" }))).toBe(false);
  });
});

describe("text and note", () => {
  const text = (overrides = {}) => ({
    x: 0,
    y: 0,
    text: "Hello",
    fontSize: 24,
    color: "#F1F5F9",
    ...overrides,
  });
  const note = (overrides = {}) => ({
    x: 0,
    y: 0,
    w: 200,
    h: 200,
    text: "Idea",
    color: "#A8EFCF",
    fontSize: 18,
    ...overrides,
  });

  it("text must not be empty and is limited to 1 000 characters", () => {
    expect(ok(textDataSchema, text())).toBe(true);
    expect(ok(textDataSchema, text({ text: "" }))).toBe(false);
    expect(ok(textDataSchema, text({ text: "a".repeat(1000) }))).toBe(true);
    expect(ok(textDataSchema, text({ text: "a".repeat(1001) }))).toBe(false);
  });

  it("text width is optional (null) or 10-4000", () => {
    expect(textDataSchema.parse(text()).w).toBeNull();
    expect(ok(textDataSchema, text({ w: 300 }))).toBe(true);
    expect(ok(textDataSchema, text({ w: 5 }))).toBe(false);
  });

  it("font size is 8-96", () => {
    expect(ok(textDataSchema, text({ fontSize: 7 }))).toBe(false);
    expect(ok(textDataSchema, text({ fontSize: 97 }))).toBe(false);
    expect(ok(textDataSchema, text({ fontSize: 48 }))).toBe(true);
  });

  it("a note can only use the seven sticky-note colours", () => {
    expect(NOTE_COLORS).toHaveLength(7);
    for (const color of NOTE_COLORS) expect(ok(noteDataSchema, note({ color }))).toBe(true);
    expect(ok(noteDataSchema, note({ color: "#FF0000" }))).toBe(false);
    expect(ok(noteDataSchema, note({ color: "#a8efcf" }))).toBe(false); // exact spelling only
    expect(ok(noteDataSchema, note({ color: "red" }))).toBe(false);
  });

  it("a note starts 200 x 200 with 18 px text", () => {
    expect(NOTE_DEFAULT_SIZE).toBe(200);
    expect(NOTE_DEFAULT_FONT_SIZE).toBe(18);
  });

  it("a note may be empty but must be 120-600 units wide and high", () => {
    expect(ok(noteDataSchema, note({ text: "" }))).toBe(true);
    expect(ok(noteDataSchema, note({ w: 119 }))).toBe(false);
    expect(ok(noteDataSchema, note({ h: 601 }))).toBe(false);
    expect(ok(noteDataSchema, note({ w: 120, h: 600 }))).toBe(true);
  });
});

describe("elementSchema", () => {
  it("accepts each type of element", () => {
    expect(ok(elementSchema, { id: ID, type: "stroke", z: 1, data: stroke() })).toBe(true);
    expect(ok(elementSchema, { id: ID, type: "shape", z: 2, data: shape() })).toBe(true);
  });

  it("checks the data against the element's own type", () => {
    expect(ok(elementSchema, { id: ID, type: "stroke", z: 1, data: shape() })).toBe(false);
    expect(ok(elementSchema, { id: ID, type: "hologram", z: 1, data: {} })).toBe(false);
  });

  it("rejects a bad id or an absurd z", () => {
    expect(ok(elementSchema, { id: "x", type: "stroke", z: 1, data: stroke() })).toBe(false);
    expect(ok(elementSchema, { id: ID, type: "stroke", z: 1e12, data: stroke() })).toBe(false);
  });
});

describe("operations", () => {
  it("accepts a create, an update and a delete", () => {
    expect(ok(opSchema, { kind: "create", id: ID, type: "stroke", z: 1, data: stroke() })).toBe(
      true,
    );
    expect(ok(opSchema, { kind: "update", id: ID, patch: { x: 5, y: 6 } })).toBe(true);
    expect(ok(opSchema, { kind: "delete", id: ID })).toBe(true);
  });

  it("accepts an optional opId and rejects an absurd one", () => {
    expect(ok(opSchema, { kind: "delete", id: ID, opId: "op_1" })).toBe(true);
    expect(ok(opSchema, { kind: "delete", id: ID, opId: "x".repeat(65) })).toBe(false);
  });

  it("rejects an unknown kind of operation", () => {
    expect(ok(opSchema, { kind: "explode", id: ID })).toBe(false);
  });

  it("a create is checked against its element type's rule", () => {
    expect(
      ok(opSchema, {
        kind: "create",
        id: ID,
        type: "stroke",
        z: 1,
        data: stroke({ color: "nope" }),
      }),
    ).toBe(false);
  });

  it("an update must change something and only known fields with valid values", () => {
    expect(ok(patchSchema, {})).toBe(false);
    expect(ok(patchSchema, { color: "bad" })).toBe(false);
    expect(ok(patchSchema, { x: 99_999 })).toBe(false);
    expect(ok(patchSchema, { text: "a".repeat(1001) })).toBe(false);
    expect(ok(patchSchema, { fill: null })).toBe(true);
    expect(ok(patchSchema, { z: 12 })).toBe(true);
  });

  it("an update drops fields it does not know (cannot sneak in an owner or a type)", () => {
    const parsed = patchSchema.parse({ x: 1, type: "note", createdBy: "someone" });
    expect(parsed).toEqual({ x: 1 });
  });
});
