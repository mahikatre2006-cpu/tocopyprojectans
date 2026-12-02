// Board roles and the permission matrix (PRD §3.2).
// The server enforces this table; the client mirrors it to show/hide controls.

export const ROLES = Object.freeze({
  OWNER: "owner",
  EDITOR: "editor",
  VIEWER: "viewer",
});

export const ROLE_LIST = Object.freeze([ROLES.VIEWER, ROLES.EDITOR, ROLES.OWNER]);

/** Roles that can be granted through an invite (never "owner"). */
export const INVITE_ROLES = Object.freeze([ROLES.EDITOR, ROLES.VIEWER]);

const RANK = Object.freeze({ [ROLES.VIEWER]: 1, [ROLES.EDITOR]: 2, [ROLES.OWNER]: 3 });

export const ACTIONS = Object.freeze({
  BOARD_VIEW: "board:view",
  BOARD_EXPORT: "board:export",
  ELEMENT_EDIT: "element:edit",
  HISTORY_UNDO: "history:undo",
  BOARD_SHARE: "board:share",
  MEMBER_MANAGE: "member:manage",
  BOARD_RENAME: "board:rename",
  BOARD_DELETE: "board:delete",
  BOARD_LEAVE: "board:leave",
});

const ALLOWED = Object.freeze({
  [ROLES.OWNER]: new Set([
    ACTIONS.BOARD_VIEW,
    ACTIONS.BOARD_EXPORT,
    ACTIONS.ELEMENT_EDIT,
    ACTIONS.HISTORY_UNDO,
    ACTIONS.BOARD_SHARE,
    ACTIONS.MEMBER_MANAGE,
    ACTIONS.BOARD_RENAME,
    ACTIONS.BOARD_DELETE,
  ]),
  [ROLES.EDITOR]: new Set([
    ACTIONS.BOARD_VIEW,
    ACTIONS.BOARD_EXPORT,
    ACTIONS.ELEMENT_EDIT,
    ACTIONS.HISTORY_UNDO,
    ACTIONS.BOARD_LEAVE,
  ]),
  [ROLES.VIEWER]: new Set([ACTIONS.BOARD_VIEW, ACTIONS.BOARD_EXPORT, ACTIONS.BOARD_LEAVE]),
});

export function isRole(value) {
  return Object.prototype.hasOwnProperty.call(RANK, value);
}

/** True when `role` is at least as privileged as `minRole` (viewer < editor < owner). */
export function roleAtLeast(role, minRole) {
  return isRole(role) && isRole(minRole) && RANK[role] >= RANK[minRole];
}

/** True when `role` may perform `action`. Unknown roles/actions are denied. */
export function can(role, action) {
  return isRole(role) && ALLOWED[role].has(action);
}
