import { isObjectId } from "@boardly/shared";
import { AppError } from "./errors.js";

// A "cursor" marks where one page of the board list ended, so the next request can continue right
// after it. It is handed to the client as one opaque string; the client only sends it back.
//
// Why not page numbers? Boards are opened (and so re-ordered) all the time. With "page 2" a board
// could be skipped or shown twice. A cursor says "continue after THIS board", which stays correct.

const invalidCursor = () =>
  AppError.badRequest("Invalid cursor.", [{ path: "cursor", message: "Invalid cursor." }]);

/** Turn "where the page ended" into a string: the last board's open time and its membership id. */
export function encodeCursor({ openedAt, id }) {
  const payload = { t: openedAt.getTime(), id: String(id) };
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

/** Read a cursor string back. Anything that is not a cursor we made throws a 400 error. */
export function decodeCursor(text) {
  try {
    const { t, id } = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    if (Number.isFinite(t) && isObjectId(id)) return { openedAt: new Date(t), id };
  } catch {
    // fall through to the error below
  }
  throw invalidCursor();
}
