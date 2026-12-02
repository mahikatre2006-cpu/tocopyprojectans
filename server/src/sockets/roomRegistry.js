import { PRESENCE_COLORS, roleAtLeast, ROLES } from "@boardly/shared";

/**
 * Who has which board open right now (in this server process only).
 *
 * One entry per PERSON, not per browser tab: someone with two tabs open appears once, with
 * `sockets` listing both connections. The registry is also where a person's current role on
 * the board is kept while they are connected, so a role change takes effect immediately.
 *
 *   boards: boardId -> Map(userId -> { userId, displayName, color, role, sockets: Set(socketId) })
 */
export function createRoomRegistry() {
  const boards = new Map();

  const room = (boardId) => boards.get(String(boardId));

  /** The colour used by the fewest people on this board, so neighbours look different. */
  function leastUsedColor(members) {
    const used = new Map(PRESENCE_COLORS.map((color) => [color, 0]));
    for (const member of members.values())
      used.set(member.color, (used.get(member.color) ?? 0) + 1);
    return [...used.entries()].sort((a, b) => a[1] - b[1])[0][0];
  }

  const publicEntry = (member) => ({
    userId: member.userId,
    displayName: member.displayName,
    color: member.color,
    role: member.role,
    connections: member.sockets.size,
  });

  return {
    /**
     * Add a connection. Returns { entry, isNewPerson }: isNewPerson is false when the same person
     * was already here through another tab (nobody needs to be told they "joined" again).
     */
    add(boardId, { userId, displayName, role, socketId }) {
      const key = String(boardId);
      if (!boards.has(key)) boards.set(key, new Map());
      const members = boards.get(key);

      let member = members.get(userId);
      const isNewPerson = !member;
      if (!member) {
        member = {
          userId,
          displayName,
          color: leastUsedColor(members),
          role,
          sockets: new Set(),
        };
        members.set(userId, member);
      }
      member.role = role; // the database was just asked, so this is the freshest truth
      member.displayName = displayName;
      member.sockets.add(socketId);
      return { entry: publicEntry(member), isNewPerson };
    },

    /** Remove a connection. Returns { wasLast }: true when the person has no other tab on the board. */
    remove(boardId, userId, socketId) {
      const members = room(boardId);
      const member = members?.get(userId);
      if (!member) return { wasLast: false };

      member.sockets.delete(socketId);
      if (member.sockets.size > 0) return { wasLast: false };
      members.delete(userId);
      if (members.size === 0) boards.delete(String(boardId));
      return { wasLast: true };
    },

    list(boardId) {
      return [...(room(boardId)?.values() ?? [])].map(publicEntry);
    },

    has(boardId, userId) {
      return Boolean(room(boardId)?.has(userId));
    },

    peopleCount(boardId) {
      return room(boardId)?.size ?? 0;
    },

    getRole(boardId, userId) {
      return room(boardId)?.get(userId)?.role ?? null;
    },

    canEdit(boardId, userId) {
      return roleAtLeast(this.getRole(boardId, userId), ROLES.EDITOR);
    },

    setRole(boardId, userId, role) {
      const member = room(boardId)?.get(userId);
      if (member) member.role = role;
      return Boolean(member);
    },

    /** Socket ids of one person's connections to a board. */
    socketIds(boardId, userId) {
      return [...(room(boardId)?.get(userId)?.sockets ?? [])];
    },

    /** Socket ids of everyone connected to a board. */
    allSocketIds(boardId) {
      return [...(room(boardId)?.values() ?? [])].flatMap((member) => [...member.sockets]);
    },

    /** Forget a person completely (they were removed from the board). */
    removePerson(boardId, userId) {
      const members = room(boardId);
      members?.delete(userId);
      if (members?.size === 0) boards.delete(String(boardId));
    },

    clear(boardId) {
      boards.delete(String(boardId));
    },
  };
}

export const roomName = (boardId) => `board:${boardId}`;
