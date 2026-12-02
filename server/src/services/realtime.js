/**
 * Hooks for people who currently have a board open ("live sessions").
 *
 * When something changes (a board is renamed, someone's role changes, a member is removed ...),
 * the people looking at that board should find out immediately. That needs the real-time
 * connection, which is built in module M8. Until then every hook does nothing, so the rest of the
 * code can already call them in the right places. M8 will pass in a version that really sends
 * messages (createApp({ realtime })).
 */
export const noRealtime = {
  boardRenamed(_boardId, _name) {},
  boardDeleted(_boardId) {},
  memberLeft(_boardId, _userId) {},
  memberRoleChanged(_boardId, _userId, _role) {},
  memberRemoved(_boardId, _userId) {},
};
