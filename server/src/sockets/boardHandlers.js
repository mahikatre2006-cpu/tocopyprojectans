import {
  EVENTS,
  MAX_MEMBERS_PER_BOARD,
  MAX_OPS_PER_BATCH,
  OP_REJECT_REASONS,
  RATE_VIOLATIONS_BEFORE_DISCONNECT,
  RATE_VIOLATION_WINDOW_MS,
  SNAPSHOT_CHUNK_SIZE,
  SNAPSHOT_CHUNK_THRESHOLD,
  SOCKET_RATE,
  boardJoinSchema,
  cursorLeaveSchema,
  cursorMoveSchema,
  elementPreviewSchema,
  opsSubmitSchema,
  strokeProgressSchema,
} from "@boardly/shared";
import { Board } from "../models/Board.js";
import { Membership } from "../models/Membership.js";
import { User } from "../models/User.js";
import { createTokenBucket } from "../utils/tokenBucket.js";
import { roomName } from "./roomRegistry.js";

const { FORBIDDEN, RATE_LIMITED, PAYLOAD_TOO_LARGE } = OP_REJECT_REASONS;

/**
 * What one connected browser can do once it is connected (PRD M8-02 ... M8-09):
 *   board:join / board:leave   open and close a board
 *   ops:submit                 save changes (editors and owners only)
 *   stroke:progress, element:preview   live previews for the others (editors and owners only)
 *   cursor:move / cursor:leave         where your pointer is (every member, viewers included)
 *
 * Nothing the browser says is trusted: the board is looked up in the database, the role comes
 * from the registry (kept up to date by the REST routes), and every payload is checked with the
 * shared rules. A handler that throws is caught and logged; it can never stop the server.
 */
export function registerBoardHandlers({
  io,
  socket,
  realtime,
  elementService,
  logger,
  snapshotLimits = { threshold: SNAPSHOT_CHUNK_THRESHOLD, chunkSize: SNAPSHOT_CHUNK_SIZE },
}) {
  const { registry } = realtime;
  const userId = socket.data.user.id;

  const opsBucket = createTokenBucket({
    perSecond: SOCKET_RATE.opsPerSecond,
    burst: SOCKET_RATE.opsBurst,
  });
  const previewBucket = createTokenBucket({
    perSecond: SOCKET_RATE.volatilePerSecond,
    burst: SOCKET_RATE.volatilePerSecond,
  });
  let violations = []; // when this connection last went over a limit
  let snapshotCounter = 0; // numbers the board loads of this connection

  socket.data.boardId = null;

  /** Wrap a handler so a missing callback is harmless and a thrown error never escapes. */
  function safely(name, handler) {
    socket.on(name, async (payload, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      try {
        await handler(payload, reply);
      } catch (err) {
        logger.error({ err, event: name, socketId: socket.id }, "socket handler failed");
        reply({ ok: false, code: "INTERNAL" });
      }
    });
  }

  /** Counts how often this connection hit a limit; too often and it is cut off. */
  function noteViolation() {
    const now = Date.now();
    violations = violations.filter((time) => now - time < RATE_VIOLATION_WINDOW_MS);
    violations.push(now);
    if (violations.length > RATE_VIOLATIONS_BEFORE_DISCONNECT) {
      socket.emit(EVENTS.ERROR, { code: "RATE_LIMITED", message: "Too many requests." });
      logger.warn({ socketId: socket.id, userId }, "socket disconnected for flooding");
      socket.disconnect(true);
    }
  }

  // --- leaving -------------------------------------------------------------------------------------

  function leaveCurrentBoard() {
    const boardId = socket.data.boardId;
    if (!boardId) return;
    socket.data.boardId = null;
    socket.leave(roomName(boardId));
    const { wasLast } = registry.remove(boardId, userId, socket.id);
    if (wasLast) io.to(roomName(boardId)).emit(EVENTS.PRESENCE_LEAVE, { userId });
    logger.debug({ boardId, userId }, "left board");
  }

  socket.on("disconnect", leaveCurrentBoard);

  safely(EVENTS.BOARD_LEAVE, (_payload, reply) => {
    leaveCurrentBoard();
    reply({ ok: true });
  });

  // --- joining -------------------------------------------------------------------------------------

  safely(EVENTS.BOARD_JOIN, async (payload, reply) => {
    const parsed = boardJoinSchema.safeParse(payload);
    if (!parsed.success) return reply({ ok: false, code: "VALIDATION" });
    const { boardId } = parsed.data;

    // One board at a time per connection. (Re-joining the SAME board, to refresh it, keeps the
    // person present so nobody sees them leave and come back.)
    if (socket.data.boardId !== boardId) leaveCurrentBoard();

    // The database decides who may enter - never the browser. A missing board and a missing
    // membership look the same on purpose.
    const [membership, board, user] = await Promise.all([
      Membership.findOne({ boardId, userId }).lean(),
      Board.findById(boardId).select("elementCount").lean(),
      User.findById(userId).select("displayName").lean(),
    ]);
    if (!membership || !board || !user) return reply({ ok: false, code: "NOT_FOUND" });

    if (!registry.has(boardId, userId) && registry.peopleCount(boardId) >= MAX_MEMBERS_PER_BOARD) {
      return reply({ ok: false, code: "BOARD_FULL" });
    }
    if (socket.disconnected) return; // they left while we were checking

    // Enter the room BEFORE reading the board. Reading a big board takes seconds; anything others
    // draw in that time is announced to the room, so it must already reach this person (their
    // browser holds those changes back until the board has arrived, then applies the newer ones).
    socket.join(roomName(boardId));
    socket.data.boardId = boardId;
    const { entry, isNewPerson } = registry.add(boardId, {
      userId,
      displayName: user.displayName,
      role: membership.role,
      socketId: socket.id,
    });

    // Starting a new load cancels the rest of an earlier one still being sent to this socket.
    snapshotCounter += 1;
    const snapshotId = snapshotCounter;
    socket.data.snapshotId = snapshotId;

    let elements;
    let rest = null; // what is left to send for a big board
    try {
      await elementService.whenBoardIdle(boardId); // see the comment on whenBoardIdle
      if ((board.elementCount ?? 0) >= snapshotLimits.threshold) {
        ({ elements, rest } = await startStreaming(boardId));
      } else {
        elements = await elementService.loadSnapshot(boardId);
      }
    } catch (err) {
      leaveCurrentBoard(); // could not read the board: do not stay half-joined
      throw err;
    }
    if (socket.disconnected) return; // they left while we were loading

    reply({
      ok: true,
      role: membership.role,
      you: { userId, displayName: entry.displayName, color: entry.color },
      elements,
      // Only for a big board: the rest follows in board:snapshot-chunk messages (PRD M10-03).
      ...(rest ? { snapshot: { id: snapshotId, more: true, total: board.elementCount } } : {}),
      presence: registry.list(boardId),
      serverTime: Date.now(),
    });
    if (isNewPerson) socket.to(roomName(boardId)).emit(EVENTS.PRESENCE_JOIN, entry);
    if (rest) sendRemainingChunks(boardId, snapshotId, rest);

    Membership.updateOne({ _id: membership._id }, { lastOpenedAt: new Date() }).catch(() => {});
    logger.debug({ boardId, userId, role: membership.role }, "joined board");
  });

  /**
   * Read the first chunk of a big board. Looking one chunk ahead tells us whether there is more
   * (the stored element count can be out of date): if not, the whole board is sent in the reply.
   * Returns { elements, rest } where rest is null or { stream, ahead }.
   */
  async function startStreaming(boardId) {
    const stream = elementService.streamSnapshot(boardId, snapshotLimits.chunkSize);
    const first = await stream.next();
    const ahead = await stream.next();
    if (ahead.done) return { elements: first.value, rest: null };
    return { elements: first.value, rest: { stream, ahead } };
  }

  /** Send the remaining chunks of a big board to this one socket, then say it is complete. */
  async function sendRemainingChunks(boardId, snapshotId, { stream, ahead }) {
    const stale = () => socket.disconnected || socket.data.snapshotId !== snapshotId;
    try {
      let current = ahead;
      for (let seq = 1; !stale(); seq += 1) {
        const next = await stream.next();
        socket.emit(EVENTS.BOARD_SNAPSHOT_CHUNK, {
          boardId,
          snapshotId,
          seq,
          elements: current.value,
          last: next.done,
        });
        if (next.done) return;
        current = next;
      }
      await stream.return(); // cancelled: stop reading
    } catch (err) {
      logger.error({ err, boardId }, "could not stream the board");
      await stream.return().catch(() => {});
      socket.emit(EVENTS.BOARD_RESYNC, { boardId }); // the client simply asks again
    }
  }

  // --- saving changes ------------------------------------------------------------------------------

  /** Every op in the batch gets the same rejection. */
  const rejectAll = (ops, reason) =>
    ops.map((op) => ({
      opId: typeof op?.opId === "string" ? op.opId : undefined,
      status: "rejected",
      reason,
    }));

  safely(EVENTS.OPS_SUBMIT, async (payload, reply) => {
    const parsed = opsSubmitSchema.safeParse(payload);
    if (!parsed.success) return reply({ ok: false, code: "VALIDATION" });
    const { boardId, batchId, ops } = parsed.data;

    if (boardId !== socket.data.boardId) return reply({ ok: false, code: "NOT_JOINED" });

    const answer = (results) => {
      const message = { batchId, results };
      socket.emit(EVENTS.OPS_ACK, message);
      reply({ ok: true, ...message });
    };

    if (ops.length > MAX_OPS_PER_BATCH) return answer(rejectAll(ops, PAYLOAD_TOO_LARGE));

    // The role is read fresh on every batch, so a demotion applies at once.
    if (!registry.canEdit(boardId, userId)) {
      logger.warn({ boardId, userId, ops: ops.length }, "rejected ops: not allowed to edit");
      socket.emit(EVENTS.BOARD_RESYNC, { boardId }); // heal a client that still thinks it can edit
      return answer(rejectAll(ops, FORBIDDEN));
    }

    if (!opsBucket.take(ops.length)) {
      noteViolation();
      logger.warn({ boardId, userId, ops: ops.length }, "rejected ops: rate limited");
      return answer(rejectAll(ops, RATE_LIMITED));
    }

    const started = Date.now();
    const { results, persistFailed } = await elementService.applyOps(boardId, userId, ops, {
      // Others hear about the change before it is saved, to keep the delay short.
      beforeWrite: (applied) =>
        socket
          .to(roomName(boardId))
          .emit(EVENTS.OPS_APPLIED, { boardId, by: userId, ops: applied }),
    });

    const rejected = results.filter((result) => result.status === "rejected");
    if (rejected.length > 0) {
      logger.info(
        { boardId, userId, reasons: rejected.map((result) => result.reason) },
        "some ops rejected",
      );
    }
    if (persistFailed) io.to(roomName(boardId)).emit(EVENTS.BOARD_RESYNC, { boardId });

    answer(results);
    logger.debug({ boardId, ops: ops.length, ms: Date.now() - started }, "ops applied");
  });

  // --- live previews (never saved, may be dropped) -------------------------------------------------

  /** Shared checks for previews. Returns the parsed payload, or null to drop it silently. */
  function checkedPreview(schema, payload) {
    const parsed = schema.safeParse(payload);
    if (!parsed.success) return null;
    const { boardId } = parsed.data;
    if (boardId !== socket.data.boardId || !registry.canEdit(boardId, userId)) return null;
    if (!previewBucket.take(1)) return null;
    return parsed.data;
  }

  socket.on(EVENTS.STROKE_PROGRESS, (payload) => {
    const data = checkedPreview(strokeProgressSchema, payload);
    if (!data) return;
    const { boardId, ...rest } = data;
    socket.to(roomName(boardId)).volatile.emit(EVENTS.STROKE_PROGRESS, { ...rest, by: userId });
  });

  socket.on(EVENTS.ELEMENT_PREVIEW, (payload) => {
    const data = checkedPreview(elementPreviewSchema, payload);
    if (!data) return;
    const { boardId, ...rest } = data;
    socket.to(roomName(boardId)).volatile.emit(EVENTS.ELEMENT_PREVIEW, { ...rest, by: userId });
  });

  // --- cursors (M9): any member may share where their pointer is ---------------------------------

  socket.on(EVENTS.CURSOR_MOVE, (payload) => {
    const parsed = cursorMoveSchema.safeParse(payload);
    if (!parsed.success) return;
    const { boardId, x, y } = parsed.data;
    if (boardId !== socket.data.boardId || !previewBucket.take(1)) return;
    // Only the id and the position leave the server: the others already know the name and colour
    // from the presence list, and nothing else about the person is ever shared.
    socket.to(roomName(boardId)).volatile.emit(EVENTS.CURSOR_UPDATE, { userId, x, y });
  });

  socket.on(EVENTS.CURSOR_LEAVE, (payload) => {
    const parsed = cursorLeaveSchema.safeParse(payload);
    if (!parsed.success || parsed.data.boardId !== socket.data.boardId) return;
    socket.to(roomName(parsed.data.boardId)).emit(EVENTS.CURSOR_LEAVE, { userId });
  });
}
