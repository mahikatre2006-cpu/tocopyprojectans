import { api } from "./api.js";

// One small function per board action, so pages read like plain sentences:
//   const board = await createBoard("Sprint planning");
// Each one returns the board (or nothing) and throws an ApiError when the server says no.

const boardUrl = (boardId) => `/boards/${encodeURIComponent(boardId)}`;

/** Create a board. A blank name lets the server use its default ("Untitled board"). */
export async function createBoard(name) {
  const body = name?.trim() ? { name } : {};
  const data = await api("/boards", { method: "POST", body });
  return data.board;
}

/**
 * One page of the dashboard list: the boards the user owns or has joined, most recently opened first.
 *
 *   filter   "all" (default) | "owned" | "joined"
 *   q        search text (part of a board name)
 *   cursor   the `nextCursor` of the previous page, to get the next one
 *
 * Returns { items, nextCursor } - `nextCursor` is null on the last page.
 */
export function listBoards({ filter = "all", q = "", cursor = "", limit } = {}) {
  const params = new URLSearchParams();
  if (filter !== "all") params.set("filter", filter);
  if (q.trim()) params.set("q", q.trim());
  if (limit) params.set("limit", String(limit));
  if (cursor) params.set("cursor", cursor);

  const query = params.toString();
  return api(`/boards${query ? `?${query}` : ""}`);
}

/** Add the next page to the boards already shown, without ever listing the same board twice. */
export function appendUnique(existing, more) {
  const seen = new Set(existing.map((board) => board.id));
  return [...existing, ...more.filter((board) => !seen.has(board.id))];
}

/** Fetch a board the user belongs to (the result includes the user's role). */
export async function fetchBoard(boardId) {
  const data = await api(boardUrl(boardId));
  return data.board;
}

/** Rename a board (owner only). */
export async function renameBoard(boardId, name) {
  const data = await api(boardUrl(boardId), { method: "PATCH", body: { name } });
  return data.board;
}

/** Delete a board for everyone (owner only). */
export function deleteBoard(boardId) {
  return api(boardUrl(boardId), { method: "DELETE" });
}

/** Stop being a member of a board (editors and viewers). */
export function leaveBoard(boardId) {
  return api(`${boardUrl(boardId)}/leave`, { method: "POST" });
}
