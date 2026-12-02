import { api } from "./api.js";

// The people on a board. Anyone on the board can list them; only the owner can change or remove.

const membersUrl = (boardId) => `/boards/${encodeURIComponent(boardId)}/members`;
const memberUrl = (boardId, userId) => `${membersUrl(boardId)}/${encodeURIComponent(userId)}`;

/** Everyone on the board: [{ userId, displayName, role }], the owner first. */
export async function listMembers(boardId) {
  const data = await api(membersUrl(boardId));
  return data.members;
}

/** Make a member an "editor" or a "viewer" (owner only). */
export async function changeMemberRole(boardId, userId, role) {
  const data = await api(memberUrl(boardId, userId), { method: "PATCH", body: { role } });
  return data.member;
}

/** Remove a member from the board (owner only). */
export function removeMember(boardId, userId) {
  return api(memberUrl(boardId, userId), { method: "DELETE" });
}
