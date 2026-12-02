// Socket.IO event names (PRD §11). Naming convention: "domain:action".
// Payload schemas are added with the modules that use them (M8, M9).

export const EVENTS = Object.freeze({
  // board lifecycle
  BOARD_JOIN: "board:join", // client -> server (ack)
  BOARD_LEAVE: "board:leave", // client -> server (ack)
  BOARD_RENAMED: "board:renamed", // server -> room
  BOARD_DELETED: "board:deleted", // server -> room
  BOARD_RESYNC: "board:resync", // server -> room
  BOARD_SNAPSHOT_CHUNK: "board:snapshot-chunk", // server -> one client: the rest of a big board

  // durable operations
  OPS_SUBMIT: "ops:submit", // client -> server (editor+)
  OPS_APPLIED: "ops:applied", // server -> others in room
  OPS_ACK: "ops:ack", // server -> sender

  // ephemeral previews (volatile, never stored)
  STROKE_PROGRESS: "stroke:progress", // both directions
  ELEMENT_PREVIEW: "element:preview", // both directions

  // cursors and presence
  CURSOR_MOVE: "cursor:move", // client -> server
  CURSOR_UPDATE: "cursor:update", // server -> others
  CURSOR_LEAVE: "cursor:leave", // both directions
  PRESENCE_JOIN: "presence:join",
  PRESENCE_LEAVE: "presence:leave",
  PRESENCE_ROLE: "presence:role",

  // membership
  MEMBER_ROLE_CHANGED: "member:role-changed", // server -> affected user
  MEMBER_REMOVED: "member:removed", // server -> affected user

  // misc
  ERROR: "error",
});

/** Reasons an individual op can be rejected (PRD §11.3). */
export const OP_REJECT_REASONS = Object.freeze({
  FORBIDDEN: "FORBIDDEN",
  VALIDATION: "VALIDATION",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  BOARD_LIMIT: "BOARD_LIMIT",
  RATE_LIMITED: "RATE_LIMITED",
  PERSIST_FAILED: "PERSIST_FAILED",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
});
