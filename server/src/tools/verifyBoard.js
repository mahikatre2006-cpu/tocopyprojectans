import { isDeepStrictEqual } from "node:util";
import { io as connect } from "socket.io-client";
import { EVENTS } from "@boardly/shared";
import { Board } from "../models/Board.js";
import { Element, toWireElement } from "../models/Element.js";
import { Membership } from "../models/Membership.js";
import { signAccessToken } from "../utils/tokens.js";

// Dev tool (PRD M10-08): is what people RECEIVE when they open a board exactly what is STORED?
// It opens the board over a real socket, as a person would, reads the same board straight from the
// database, and lists every difference. It also checks that the board's element count is right.
// Used by tests and before a demo; the command line wrapper is scripts/verify-board.js.

const byDrawingOrder = (a, b) => a.z - b.z || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Compare the elements received over the socket with the ones in the database.
 * Both are lists of { id, type, z, rev, data }. Returns
 *   { ok, missingInSocket, missingInDb, different: [{ id, fields }], orderMismatch, duplicates }
 * `different` names the fields that differ (type, z, rev, data); `orderMismatch` is true when the
 * socket list is not in drawing order (z, then id), which is how the server promises to send it.
 */
export function diffSnapshots(socketElements, dbElements) {
  const socketById = new Map();
  const duplicates = [];
  for (const element of socketElements) {
    if (socketById.has(element.id)) duplicates.push(element.id);
    socketById.set(element.id, element);
  }
  const dbById = new Map(dbElements.map((element) => [element.id, element]));

  const missingInSocket = [...dbById.keys()].filter((id) => !socketById.has(id));
  const missingInDb = [...socketById.keys()].filter((id) => !dbById.has(id));
  const different = [];
  for (const [id, fromSocket] of socketById) {
    const fromDb = dbById.get(id);
    if (!fromDb) continue;
    const fields = ["type", "z", "rev", "data"].filter(
      (field) => !isDeepStrictEqual(fromSocket[field], fromDb[field]),
    );
    if (fields.length > 0) different.push({ id, fields });
  }

  const sorted = [...socketElements].sort(byDrawingOrder);
  const orderMismatch = socketElements.some((element, index) => element.id !== sorted[index].id);

  const ok =
    missingInSocket.length === 0 &&
    missingInDb.length === 0 &&
    different.length === 0 &&
    duplicates.length === 0 &&
    !orderMismatch;
  return { ok, missingInSocket, missingInDb, different, orderMismatch, duplicates };
}

/** Open the board over a socket as `token`'s owner and collect everything that is sent. */
function receiveSnapshot({ url, token, boardId, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const socket = connect(url, {
      auth: { token },
      transports: ["websocket"],
      reconnection: false,
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`No complete board received within ${timeoutMs / 1000} s.`));
    }, timeoutMs);
    const finish = (value, error) => {
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve(value);
    };

    let elements = [];
    let chunks = 0;
    let snapshotId = null;
    socket.on("connect_error", (error) =>
      finish(null, new Error(`Cannot connect: ${error.message}`)),
    );
    socket.on(EVENTS.BOARD_SNAPSHOT_CHUNK, (message) => {
      if (message.snapshotId !== snapshotId) return;
      elements = elements.concat(message.elements);
      chunks += 1;
      if (message.last) finish({ elements, chunks });
    });
    socket.on("connect", async () => {
      try {
        const reply = await socket.emitWithAck(EVENTS.BOARD_JOIN, { boardId });
        if (!reply.ok) return finish(null, new Error(`The server refused the join: ${reply.code}`));
        elements = reply.elements;
        if (reply.snapshot?.more)
          snapshotId = reply.snapshot.id; // the rest arrives in chunks
        else finish({ elements, chunks });
      } catch (error) {
        finish(null, error);
      }
    });
  });
}

/**
 * Check one board. Needs the database connected (mongoose) and the server running at `url`.
 * Returns { ok, board, counts: { socket, database, stored }, diff, chunks }.
 *
 * It joins as the board's owner, so for a moment the owner shows as "online" on the board; the
 * owner's "last opened" time is put back afterwards so the dashboard order does not change.
 */
export async function verifyBoard({ boardId, env, url, timeoutMs = 60_000 }) {
  const board = await Board.findById(boardId).lean();
  if (!board) throw new Error(`No board with id ${boardId}.`);
  const owner = await Membership.findOne({ boardId, userId: board.ownerId });
  if (!owner) throw new Error("The board has no owner membership, so the check cannot join it.");
  const openedBefore = owner.lastOpenedAt;

  const token = signAccessToken({ _id: board.ownerId, displayName: "verify-board" }, env);
  const received = await receiveSnapshot({ url, token, boardId: String(board._id), timeoutMs });
  await new Promise((resolve) => setTimeout(resolve, 200)); // let the server finish its own update
  await Membership.updateOne({ _id: owner._id }, { lastOpenedAt: openedBefore });

  const stored = (await Element.find({ boardId }).sort({ z: 1, id: 1 }).lean()).map(toWireElement);
  // Chunks of a big board come in id order (the browser sorts them); compare in drawing order.
  const socketElements =
    received.chunks > 0 ? [...received.elements].sort(byDrawingOrder) : received.elements;
  const diff = diffSnapshots(socketElements, stored);
  const counts = {
    socket: socketElements.length,
    database: stored.length,
    stored: board.elementCount ?? 0, // the number kept on the board itself
  };
  const countOk = counts.stored === counts.database;
  return {
    ok: diff.ok && countOk,
    board: { id: String(board._id), name: board.name },
    counts,
    countOk,
    diff,
    chunks: received.chunks,
  };
}
