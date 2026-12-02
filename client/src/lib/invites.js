import { api } from "./api.js";

// One small function per invite action. They return the data (or nothing) and throw an ApiError
// when the server says no - for example { code: "INVITE_EXPIRED" } when a link is too old.

const invitesUrl = (boardId) => `/boards/${encodeURIComponent(boardId)}/invites`;
const codeUrl = (code) => `/invites/${encodeURIComponent(code)}`;

// --- for the board's owner -------------------------------------------------------------------

/** Create an invite. `options` is { role, expiresInDays, maxUses } (see createInviteSchema). */
export async function createInvite(boardId, options) {
  const data = await api(invitesUrl(boardId), { method: "POST", body: options });
  return data.invite;
}

/** All invites of a board, newest first, each with a status (active / expired / revoked / exhausted). */
export async function listInvites(boardId) {
  const data = await api(invitesUrl(boardId));
  return data.invites;
}

/** Turn an invite off. People who already joined keep their access. */
export function revokeInvite(boardId, inviteId) {
  return api(`${invitesUrl(boardId)}/${encodeURIComponent(inviteId)}`, { method: "DELETE" });
}

// --- for anyone who received an invite -------------------------------------------------------

/** What an invite offers: { boardName, ownerName, role, alreadyMember, currentRole, boardId }. */
export function previewInvite(code) {
  return api(codeUrl(code));
}

/** Join through an invite link. Returns { boardId, role }. */
export function joinWithLink(code) {
  return api(`${codeUrl(code)}/join`, { method: "POST" });
}

/** Join by a typed room code. Returns { boardId, role }. */
export function joinWithCode(code) {
  return api("/join", { method: "POST", body: { code } });
}
