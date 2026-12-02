import { z } from "zod";
import { BOARD_NAME_MAX } from "../constants.js";

// Rules for the dashboard's board list (GET /api/boards), shared by the server and the client.

/** Which boards to show: all of them, only the ones you created, or only the ones you joined. */
export const BOARD_FILTERS = Object.freeze(["all", "owned", "joined"]);

export const BOARD_LIST_DEFAULT_LIMIT = 20;
export const BOARD_LIST_MAX_LIMIT = 50;

// The query string of the list request, e.g. ?filter=owned&q=sprint&limit=20&cursor=...
// Every value arrives as text, so numbers are converted, and anything unexpected is rejected.
export const listBoardsQuerySchema = z.object({
  filter: z.enum(BOARD_FILTERS, { error: "Choose all, owned or joined." }).default("all"),

  // Search text. Blank means "no search". Only plain text is accepted, never objects.
  q: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(BOARD_NAME_MAX, "Search text is too long.").optional(),
  ),

  // Page size. The server never returns more than 50 boards at once.
  limit: z.coerce
    .number({ error: "Limit must be a number." })
    .int("Limit must be a whole number.")
    .min(1, "Limit must be at least 1.")
    .max(BOARD_LIST_MAX_LIMIT, `Limit must be at most ${BOARD_LIST_MAX_LIMIT}.`)
    .default(BOARD_LIST_DEFAULT_LIMIT),

  // Where the previous page ended. It is an opaque value handed out by the server.
  cursor: z.string().max(200, "Invalid cursor.").optional(),
});
