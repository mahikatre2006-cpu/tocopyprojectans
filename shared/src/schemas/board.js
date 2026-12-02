import { z } from "zod";
import { BOARD_NAME_MAX } from "../constants.js";

// Validation rules for boards, shared by the server and the client forms.

// Board names are trimmed and measured in Unicode code points (so emoji count as one character).
export const boardNameSchema = z
  .string({ error: "Board name is required." })
  .trim()
  .min(1, "Board name is required.")
  .refine((name) => [...name].length <= BOARD_NAME_MAX, {
    message: `Board name must be at most ${BOARD_NAME_MAX} characters.`,
  });

// Creating a board: the name is optional. A missing or blank name becomes "Untitled board"
// (the server fills in the default), so a blank string is treated the same as "not given".
export const createBoardSchema = z.object({
  name: z
    .preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      boardNameSchema.optional(),
    )
    .optional(),
});

// Renaming: the name is required and must not be blank.
export const renameBoardSchema = z.object({
  name: boardNameSchema,
});

// A MongoDB ObjectId is 24 hex characters. Used to reject malformed ids before any database query.
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
export const isObjectId = (value) => typeof value === "string" && OBJECT_ID_PATTERN.test(value);
