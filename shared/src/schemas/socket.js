import { z } from "zod";
import { MAX_PROGRESS_NUMBERS, WORLD_LIMIT } from "../constants.js";
import { elementIdSchema, hexColorSchema, patchSchema } from "./element.js";

// The messages people send over the live connection (PRD section 11). The server checks every
// message with these rules before doing anything with it, so a hand-made message is treated the same
// as one from the app.

/** A board id as the database writes it: 24 hexadecimal characters. */
export const boardIdSchema = z
  .string()
  .regex(/^[0-9a-f]{24}$/i, "Not a board id.")
  .transform((id) => id.toLowerCase());

export const boardJoinSchema = z.object({ boardId: boardIdSchema });

/**
 * The outer envelope of a batch of changes. The ops inside stay "unknown" here on purpose: the
 * server checks them ONE BY ONE with opSchema, so a single bad op is refused without refusing
 * its neighbours.
 */
export const opsSubmitSchema = z.object({
  boardId: boardIdSchema,
  batchId: z.string().min(1).max(64),
  ops: z.array(z.unknown()).min(1),
});

const progressNumber = z.number().min(-1e5).max(1e5);

/** The newest points of a stroke somebody is drawing right now (never stored). */
export const strokeProgressSchema = z.object({
  boardId: boardIdSchema,
  id: elementIdSchema,
  style: z.object({
    color: hexColorSchema,
    width: z.number().min(1).max(24),
    opacity: z.number().min(0.05).max(1),
  }),
  pts: z
    .array(progressNumber)
    .max(MAX_PROGRESS_NUMBERS)
    .refine((list) => list.length % 2 === 0, { message: "Points must come in x, y pairs." }),
  seq: z.number().int().min(0),
  start: z.boolean().optional(),
  end: z.boolean().optional(),
  cancel: z.boolean().optional(), // the drawer gave up: peers drop the stroke at once
});

/** Where an element is being dragged or resized to, before the change is committed. */
export const elementPreviewSchema = z.object({
  boardId: boardIdSchema,
  id: elementIdSchema,
  kind: z.enum(["patch", "editing"]),
  patch: patchSchema.optional(),
});

/** Where somebody's pointer is on the board (world coordinates). Never saved. */
export const cursorMoveSchema = z.object({
  boardId: boardIdSchema,
  x: z.number().min(-WORLD_LIMIT).max(WORLD_LIMIT),
  y: z.number().min(-WORLD_LIMIT).max(WORLD_LIMIT),
});

/** The pointer left the board. */
export const cursorLeaveSchema = z.object({ boardId: boardIdSchema });
