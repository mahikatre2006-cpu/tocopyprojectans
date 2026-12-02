import { EVENTS } from "@boardly/shared";
import { createRoomRegistry, roomName } from "./roomRegistry.js";

/**
 * The part of the app that talks to people who currently have a board open.
 *
 * The REST routes (rename a board, change someone's role, delete a board ...) call these methods
 * through the `realtime` object they were given (see services/realtime.js for the do-nothing
 * version used in tests). It is created BEFORE the Socket.IO server exists, because the HTTP app
 * must be built first; `attach(io)` connects it afterwards. Until then every method does nothing.
 */
export function createRealtime({ logger } = {}) {
  const registry = createRoomRegistry();
  let io = null;

  const socketOf = (socketId) => io?.sockets.sockets.get(socketId);

  /** Take one connection out of a board: leave the room and tell it why. */
  function eject(boardId, socketId, event, payload) {
    const socket = socketOf(socketId);
    if (!socket) return;
    socket.emit(event, payload);
    socket.leave(roomName(boardId));
    socket.data.boardId = null;
  }

  return {
    registry,

    attach(socketServer) {
      io = socketServer;
    },

    boardRenamed(boardId, name) {
      io?.to(roomName(boardId)).emit(EVENTS.BOARD_RENAMED, { boardId: String(boardId), name });
    },

    boardDeleted(boardId) {
      if (!io) return;
      for (const socketId of registry.allSocketIds(boardId)) {
        eject(boardId, socketId, EVENTS.BOARD_DELETED, { boardId: String(boardId) });
      }
      registry.clear(boardId);
      logger?.info({ boardId: String(boardId) }, "board deleted, live sessions closed");
    },

    /** Someone stopped being a member (left on their own, or the owner removed them). */
    memberRemoved(boardId, userId) {
      if (!io) return;
      for (const socketId of registry.socketIds(boardId, userId)) {
        eject(boardId, socketId, EVENTS.MEMBER_REMOVED, { boardId: String(boardId) });
      }
      if (registry.has(boardId, userId)) {
        registry.removePerson(boardId, userId);
        io.to(roomName(boardId)).emit(EVENTS.PRESENCE_LEAVE, { userId });
      }
    },

    memberLeft(boardId, userId) {
      this.memberRemoved(boardId, userId);
    },

    memberRoleChanged(boardId, userId, role) {
      if (!io || !registry.setRole(boardId, userId, role)) return;
      for (const socketId of registry.socketIds(boardId, userId)) {
        socketOf(socketId)?.emit(EVENTS.MEMBER_ROLE_CHANGED, { boardId: String(boardId), role });
      }
      io.to(roomName(boardId)).emit(EVENTS.PRESENCE_ROLE, { userId, role });
    },
  };
}
