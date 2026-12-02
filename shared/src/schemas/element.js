import { z } from "zod";
import { MAX_POINTS_PER_STROKE, MAX_TEXT_CHARS, WORLD_LIMIT } from "../constants.js";

// What may be drawn on a board, and the changes ("operations") that create, edit and delete it.
// The client checks every change with these rules before applying it, and the server will check
// the very same rules for everything it receives (module M8) - so a hand-made request can never
// store something the app itself could not have drawn. See PRD §8.7 (data) and §11 (operations).

export const ELEMENT_TYPES = Object.freeze(["stroke", "shape", "text", "note"]);
export const SHAPE_KINDS = Object.freeze(["rect", "ellipse", "line", "arrow"]);

export const STROKE_WIDTH_MIN = 1;
export const STROKE_WIDTH_MAX = 24;
export const FONT_SIZE_MIN = 8;
export const FONT_SIZE_MAX = 96;
export const NOTE_SIZE_MIN = 120;
export const NOTE_SIZE_MAX = 600;
// The seven sticky-note colours (PRD section 13.5). Notes can use no other colour: that keeps the
// board tidy and lets the server refuse anything else. Text on a note is always dark.
export const NOTE_COLORS = Object.freeze([
  "#A8EFCF", // mint (default)
  "#FFC4A6", // peach
  "#13A8FF", // sky
  "#FFE066", // yellow
  "#F783AC", // pink
  "#B197FC", // violet
  "#F1F5F9", // white
]);
export const NOTE_DEFAULT_SIZE = 200;
export const NOTE_DEFAULT_FONT_SIZE = 18;
export const TEXT_WIDTH_MIN = 10;
export const TEXT_WIDTH_MAX = 4000;

// --- building blocks -----------------------------------------------------------------------------

// Where something is on the board: inside the board's limits (+-50 000 units).
const position = z.number().min(-WORLD_LIMIT).max(WORLD_LIMIT);
// Sizes and offsets relative to a position may reach across the whole board.
const offset = z
  .number()
  .min(-2 * WORLD_LIMIT)
  .max(2 * WORLD_LIMIT);

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Colour must look like #RRGGBB.");

// Ids are made by the browser that draws the element (so it shows up instantly): random text.
export const elementIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,40}$/, "Element id must be 8-40 letters, numbers, - or _.");

// Stacking order. Elements with a higher number are drawn on top.
export const zIndexSchema = z.number().min(-1e9).max(1e9);

const strokeWidth = z.number().min(STROKE_WIDTH_MIN).max(STROKE_WIDTH_MAX);
const fontSize = z.number().min(FONT_SIZE_MIN).max(FONT_SIZE_MAX);

// --- the data of each kind of element -------------------------------------------------------------

/** A freehand line. `points` is [x0, y0, x1, y1, ...] measured from the position (x, y). */
export const strokeDataSchema = z.object({
  x: position,
  y: position,
  points: z
    .array(offset)
    .min(2)
    .max(MAX_POINTS_PER_STROKE * 2)
    .refine((list) => list.length % 2 === 0, { message: "Points must come in x, y pairs." }),
  color: hexColorSchema,
  width: strokeWidth,
  opacity: z.number().min(0.05).max(1).default(1),
});

/**
 * A rectangle, ellipse, line or arrow starting at (x, y).
 * Rectangles/ellipses use w and h (their size); lines/arrows use x2 and y2 (the end point,
 * measured from the start).
 */
export const shapeDataSchema = z.object({
  kind: z.enum(SHAPE_KINDS),
  x: position,
  y: position,
  w: offset.default(0),
  h: offset.default(0),
  x2: offset.default(0),
  y2: offset.default(0),
  stroke: hexColorSchema,
  strokeWidth,
  fill: hexColorSchema.nullable().default(null),
});

/** Free-standing text. `w` is the width to wrap at, or null to wrap only at line breaks. */
export const textDataSchema = z.object({
  x: position,
  y: position,
  text: z.string().min(1).max(MAX_TEXT_CHARS),
  fontSize,
  color: hexColorSchema,
  w: z.number().min(TEXT_WIDTH_MIN).max(TEXT_WIDTH_MAX).nullable().default(null),
});

export const noteColorSchema = z.enum(NOTE_COLORS, {
  message: "Pick one of the sticky-note colours.",
});

/** A sticky note. */
export const noteDataSchema = z.object({
  x: position,
  y: position,
  w: z.number().min(NOTE_SIZE_MIN).max(NOTE_SIZE_MAX),
  h: z.number().min(NOTE_SIZE_MIN).max(NOTE_SIZE_MAX),
  text: z.string().max(MAX_TEXT_CHARS),
  color: noteColorSchema,
  fontSize,
});

/** The rule for the `data` of each type of element. */
export const ELEMENT_DATA_SCHEMAS = Object.freeze({
  stroke: strokeDataSchema,
  shape: shapeDataSchema,
  text: textDataSchema,
  note: noteDataSchema,
});

// --- whole elements ------------------------------------------------------------------------------

const elementOf = (type, data) =>
  z.object({ id: elementIdSchema, type: z.literal(type), z: zIndexSchema, data });

/** An element as it is kept on the board: { id, type, z, data }. */
export const elementSchema = z.discriminatedUnion("type", [
  elementOf("stroke", strokeDataSchema),
  elementOf("shape", shapeDataSchema),
  elementOf("text", textDataSchema),
  elementOf("note", noteDataSchema),
]);

// --- operations ----------------------------------------------------------------------------------
// Every change to a board is one of three operations (PRD §11):
//   { kind: "create", id, type, z, data }    add an element
//   { kind: "update", id, patch }            change some fields of an element
//   { kind: "delete", id }                   remove an element

// An id the client attaches to an operation so the server can answer about exactly that one.
const opIdSchema = z.string().min(1).max(64);

const createOpOf = (type, data) =>
  z.object({
    kind: z.literal("create"),
    opId: opIdSchema.optional(),
    id: elementIdSchema,
    type: z.literal(type),
    z: zIndexSchema,
    data,
  });

export const createOpSchema = z.discriminatedUnion("type", [
  createOpOf("stroke", strokeDataSchema),
  createOpOf("shape", shapeDataSchema),
  createOpOf("text", textDataSchema),
  createOpOf("note", noteDataSchema),
]);

// The fields an update may touch. Which of them make sense depends on the element's type, so the
// result is checked again against that type's rule after the patch is applied (see ElementStore).
export const patchSchema = z
  .object({
    x: position,
    y: position,
    w: offset,
    h: offset,
    x2: offset,
    y2: offset,
    points: strokeDataSchema.shape.points,
    color: hexColorSchema,
    width: strokeWidth,
    opacity: z.number().min(0.05).max(1),
    stroke: hexColorSchema,
    strokeWidth,
    fill: hexColorSchema.nullable(),
    text: z.string().max(MAX_TEXT_CHARS),
    fontSize,
    z: zIndexSchema,
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "An update must change something.",
  });

export const updateOpSchema = z.object({
  kind: z.literal("update"),
  opId: opIdSchema.optional(),
  id: elementIdSchema,
  patch: patchSchema,
});

export const deleteOpSchema = z.object({
  kind: z.literal("delete"),
  opId: opIdSchema.optional(),
  id: elementIdSchema,
});

/** Any one operation. */
export const opSchema = z.union([createOpSchema, updateOpSchema, deleteOpSchema]);
