import { isDeepStrictEqual } from "node:util";
import {
  ELEMENT_DATA_SCHEMAS,
  LAST_ACTIVITY_THROTTLE_MS,
  MAX_ELEMENTS_PER_BOARD,
  OP_REJECT_REASONS,
  opSchema,
} from "@boardly/shared";
import { Board } from "../models/Board.js";
import { Element, toWireElement } from "../models/Element.js";

const { VALIDATION, NOT_FOUND, CONFLICT, BOARD_LIMIT, PERSIST_FAILED } = OP_REJECT_REASONS;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Saving and loading what is drawn on a board (PRD M8-03/M8-04 and M10).
 *
 *   loadSnapshot(boardId)
 *       every element on the board, in drawing order - what a person receives when they open it.
 *   applyOps(boardId, userId, rawOps, { beforeWrite })
 *       checks a batch of changes, saves the good ones and says what happened to each.
 *
 * The three kinds of change (an "op"):
 *   create { id, type, z, data }   adds an element. Sending the very same create again is fine:
 *                                  that is how a retry after a lost connection stays harmless.
 *   update { id, patch }           changes some fields. Two people changing DIFFERENT fields both win;
 *                                  for the SAME field the one that reaches the server last wins.
 *   delete { id }                  removes it. Deleting something already gone is fine.
 *
 * Batches for one board run strictly one after the other (see runOneAtATime). That gives every
 * change a clear place in line, and means a person's own "create then move" can never swap places.
 * Batches that queue up while one is being saved are saved together as a group (see applyOps).
 *
 * Saving is built so that doing it twice is harmless (PRD M10): inserts are upserts, deletes and
 * "set this field" updates repeat safely. That is what makes the one automatic retry, and a
 * client sending a change again after a lost answer, safe.
 */
export function createElementService({ logger } = {}) {
  const lines = new Map(); // boardId -> the last batch queued for that board
  let accepting = true; // false once the server is shutting down
  const lastActivity = new Map(); // boardId -> when lastActivityAt was last written

  /** Run `task` after every earlier task for the same board has finished. */
  function runOneAtATime(boardId, task) {
    const key = String(boardId);
    const result = (lines.get(key) ?? Promise.resolve()).then(task, task);
    const tail = result.catch(() => {});
    lines.set(key, tail);
    tail.then(() => {
      if (lines.get(key) === tail) lines.delete(key);
    });
    return result;
  }

  /** Resolves when everything queued so far has been saved. */
  async function whenIdle() {
    await Promise.all([...lines.values()]);
  }

  /**
   * Resolves when the changes being saved for ONE board right now have been written. A person
   * who is opening the board waits for this after entering the room: a change announced just before
   * they entered may not be saved yet, and they would otherwise miss it in both places.
   */
  async function whenBoardIdle(boardId) {
    await (lines.get(String(boardId)) ?? Promise.resolve());
  }

  /**
   * Shutting down (PRD M10-06): refuse new changes (their senders retry after reconnecting) and
   * wait for the ones being saved right now, so each of them is answered before sockets close.
   */
  async function drain() {
    accepting = false;
    await whenIdle();
  }

  // The snapshot is read in ID order, never in z order. An id never changes, so a long read cannot
  // skip or repeat an element because somebody brought another one to the front meanwhile (a z
  // change moves an element inside a z-ordered index). The list is sorted for drawing afterwards.
  const byDrawingOrder = (a, b) => a.z - b.z || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  /** Every element of a board in drawing order (what a person receives when they open it). */
  async function loadSnapshot(boardId) {
    const docs = await Element.find({ boardId }).sort({ id: 1 }).lean();
    return docs.map(toWireElement).sort(byDrawingOrder);
  }

  /**
   * The same elements for a big board, a chunk at a time (PRD M10-03): the first chunk can be shown
   * while the rest is still being read. Chunks are in id order, so the receiver orders them itself.
   * Usage: for await (const chunk of streamSnapshot(boardId, 1000)) { ... }
   */
  async function* streamSnapshot(boardId, chunkSize) {
    // Ask the database for one chunk at a time: its default batches are far larger (up to 16 MB),
    // so the first chunk would otherwise only appear after most of the board had been read.
    const cursor = Element.find({ boardId })
      .sort({ id: 1 })
      .lean()
      .cursor({ batchSize: chunkSize });
    let chunk = [];
    try {
      for await (const doc of cursor) {
        chunk.push(toWireElement(doc));
        if (chunk.length >= chunkSize) {
          yield chunk;
          chunk = [];
        }
      }
    } finally {
      await cursor.close();
    }
    yield chunk; // the last one, possibly empty, so the receiver knows the stream is complete
  }

  /**
   * Batches that arrive while another one is being saved wait for their turn - and are then saved
   * TOGETHER, in the order they arrived: one read and one write for all of them instead of one
   * each. (Saving one at a time cost ~80 ms per batch against Atlas, so 20 people drawing at once
   * built a queue that never emptied; measured in M14.) Everybody still gets their own answer.
   */
  const waiting = new Map(); // boardId -> calls that have not started yet

  function applyOps(boardId, userId, rawOps, { beforeWrite } = {}) {
    if (!accepting) return Promise.resolve(refuseAll(rawOps, PERSIST_FAILED));
    return new Promise((resolve, reject) => {
      const key = String(boardId);
      const call = { userId, rawOps, beforeWrite, resolve, reject };
      if (waiting.has(key)) {
        waiting.get(key).push(call); // joins the group that is already waiting for its turn
        return;
      }
      waiting.set(key, [call]);
      runOneAtATime(boardId, async () => {
        const group = waiting.get(key); // everyone who has arrived by now
        waiting.delete(key);
        try {
          const outcomes = await applyGroup(boardId, group);
          group.forEach((member, i) => member.resolve(outcomes[i]));
        } catch (err) {
          group.forEach((member) => member.reject(err));
        }
      });
    });
  }

  /** Save the changes of several calls at once. Returns one { results, applied, persistFailed } per call. */
  async function applyGroup(boardId, calls) {
    // 1. Check the shape of every op. A bad one is refused alone.
    const parts = calls.map(({ rawOps }) => {
      const results = rawOps.map((raw) => ({ opId: opIdOf(raw), status: "rejected" }));
      const ops = []; // the valid ones, each with the position of its result
      rawOps.forEach((raw, index) => {
        const parsed = opSchema.safeParse(raw);
        if (parsed.success) ops.push({ op: parsed.data, index });
        else results[index].reason = VALIDATION;
      });
      return { results, ops, applied: [], written: [] };
    });
    const allOps = parts.flatMap((part) => part.ops);
    if (allOps.length === 0) {
      return parts.map(({ results }) => ({ results, applied: [], persistFailed: false }));
    }

    // 2. Load the elements these ops talk about, and work on a copy: the ops are applied to the
    //    copy one by one, so an op can see the effect of the ones before it in the same batch.
    const ids = [...new Set(allOps.map(({ op }) => op.id))];
    let state;
    let count = 0;
    try {
      // Both reads at the same time: each waits for the database, and batches queue behind this.
      const needsCount = allOps.some(({ op }) => op.kind === "create");
      const [found, boardCount] = await Promise.all([
        Element.find({ boardId, id: { $in: ids } }).lean(),
        needsCount ? countOf(boardId) : 0,
      ]);
      state = new Map(found.map((doc) => [doc.id, doc]));
      count = boardCount;
    } catch (err) {
      // The database could not even be read. Nobody has been told anything yet, so the sender is
      // simply asked to try again later (its changes stay in its queue).
      logger?.error({ err, boardId: String(boardId) }, "could not read board before changing it");
      return calls.map(({ rawOps }) => refuseAll(rawOps, PERSIST_FAILED));
    }

    const writes = []; // database instructions, in order (all calls together)
    let delta = 0; // how much the element count changes

    calls.forEach(({ userId }, n) => {
      const { results, ops, applied, written } = parts[n]; // applied: what other people must be told; written: result positions that depend on the write
      for (const { op, index } of ops) {
        const result = results[index];
        const current = state.get(op.id);

        if (op.kind === "create") {
          if (current) {
            // The same person sending the same element again is a retry: success, nothing to do.
            const isRetry =
              String(current.createdBy) === String(userId) &&
              current.type === op.type &&
              isDeepStrictEqual(current.data, op.data);
            if (isRetry) Object.assign(result, { status: "ok", rev: current.rev });
            else result.reason = CONFLICT;
            continue;
          }
          if (count + delta >= MAX_ELEMENTS_PER_BOARD) {
            result.reason = BOARD_LIMIT;
            continue;
          }
          const doc = {
            boardId,
            id: op.id,
            type: op.type,
            z: op.z,
            rev: 1,
            createdBy: userId,
            data: op.data,
          };
          state.set(op.id, doc);
          // An upsert, not an insert: if a retry finds the element already saved, nothing happens.
          writes.push({
            updateOne: {
              filter: { boardId, id: op.id },
              update: {
                $setOnInsert: { type: op.type, z: op.z, rev: 1, createdBy: userId, data: op.data },
              },
              upsert: true,
            },
          });
          applied.push({
            kind: "create",
            id: op.id,
            type: op.type,
            z: op.z,
            data: op.data,
            rev: 1,
          });
          delta += 1;
          Object.assign(result, { status: "ok", rev: 1 });
          written.push(index);
          continue;
        }

        if (op.kind === "delete") {
          Object.assign(result, { status: "ok" });
          if (!current) continue; // already gone: fine
          state.delete(op.id);
          writes.push({ deleteOne: { filter: { boardId, id: op.id } } });
          applied.push({ kind: "delete", id: op.id });
          delta -= 1;
          written.push(index);
          continue;
        }

        // update
        if (!current) {
          result.reason = NOT_FOUND;
          continue;
        }
        const change = mergePatch(current, op.patch);
        if (change.error) {
          result.reason = VALIDATION;
          continue;
        }
        const rev = current.rev + 1;
        state.set(op.id, { ...current, rev, z: change.z, data: change.data });
        writes.push({
          updateOne: {
            filter: { boardId, id: op.id },
            update: { $set: change.set, $inc: { rev: 1 } },
          },
        });
        applied.push({ kind: "update", id: op.id, patch: change.patch, rev });
        Object.assign(result, { status: "ok", rev });
        written.push(index);
      }
    });

    // 3. Tell the others first (low delay), then save. If saving fails, the senders hear about it
    //    and the caller sends everyone a "resync" to undo what they were told.
    calls.forEach(({ beforeWrite }, n) => {
      if (parts[n].applied.length > 0) beforeWrite?.(parts[n].applied);
    });
    const outcomes = (persistFailed) =>
      parts.map(({ results, applied, written }) => ({
        results,
        applied,
        persistFailed: persistFailed && written.length > 0,
      }));
    if (writes.length === 0) return outcomes(false);

    try {
      await saveWithOneRetry(boardId, writes, delta);
    } catch (err) {
      logger?.error({ err, boardId: String(boardId) }, "could not save board changes");
      for (const { results, written } of parts) {
        for (const index of written) {
          Object.assign(results[index], { status: "rejected", reason: PERSIST_FAILED });
          delete results[index].rev;
        }
      }
      // Some of the writes may have gone through before the failure, so the stored count can be
      // off. Put it right (best effort); the senders will send the same changes again.
      await repairCount(boardId);
      return outcomes(true);
    }
    return outcomes(false);
  }

  async function countOf(boardId) {
    const board = await Board.findById(boardId).select("elementCount").lean();
    return board?.elementCount ?? 0;
  }

  /**
   * Try the write; on a hiccup wait a moment and try once more (PRD M10 edge cases). The retry is
   * safe because every write can be repeated. After a retry the element count is re-counted, since
   * the first attempt may have changed it before failing.
   */
  async function saveWithOneRetry(boardId, writes, delta) {
    try {
      await save(boardId, writes, delta);
    } catch (firstError) {
      logger?.warn({ err: firstError }, "saving failed, retrying once");
      await wait(50 + Math.random() * 100);
      await save(boardId, writes, delta);
      await repairCount(boardId);
    }
  }

  /** Set the board's element count to the real number of elements. Never throws. */
  async function repairCount(boardId) {
    try {
      const actual = await Element.countDocuments({ boardId });
      await Board.updateOne({ _id: boardId }, { $set: { elementCount: actual } });
    } catch (err) {
      logger?.warn({ err, boardId: String(boardId) }, "could not re-count board elements");
    }
  }

  async function save(boardId, writes, delta) {
    const update = {};
    if (delta !== 0) update.$inc = { elementCount: delta };
    // lastActivityAt only needs to be roughly right: write it at most every few seconds per board.
    const now = Date.now();
    if (now - (lastActivity.get(String(boardId)) ?? 0) > LAST_ACTIVITY_THROTTLE_MS) {
      lastActivity.set(String(boardId), now);
      update.$set = { lastActivityAt: new Date(now) };
    }
    // Both writes at the same time: each is a trip to the database, and every later batch for this
    // board waits behind them. If the elements fail to save, the caller re-counts (repairCount).
    await Promise.all([
      Element.bulkWrite(writes, { ordered: true }),
      Object.keys(update).length > 0 ? Board.updateOne({ _id: boardId }, update) : null,
    ]);
  }

  return {
    loadSnapshot,
    streamSnapshot,
    applyOps,
    whenIdle,
    whenBoardIdle,
    drain,
    repairCount,
  };
}

/** Answer every op of a batch with the same refusal (nothing was applied or announced). */
function refuseAll(rawOps, reason) {
  const results = rawOps.map((raw) => {
    const valid = opSchema.safeParse(raw).success;
    return { opId: opIdOf(raw), status: "rejected", reason: valid ? reason : VALIDATION };
  });
  return { results, applied: [], persistFailed: false };
}

function opIdOf(raw) {
  return typeof raw?.opId === "string" && raw.opId.length <= 64 ? raw.opId : undefined;
}

/**
 * Merge an update's patch into an element. The RESULT is checked against the element's own type,
 * so a field that does not belong (say `text` on a stroke) cannot be slipped in.
 * Returns { data, z, patch, set } or { error }.
 *   patch  what other people are told (only the real fields)
 *   set    the database instruction: each field is set on its own, so two updates to different
 *          fields of one element never overwrite each other
 */
function mergePatch(current, patch) {
  const { z, ...dataPatch } = patch;
  const merged = ELEMENT_DATA_SCHEMAS[current.type].safeParse({ ...current.data, ...dataPatch });
  if (!merged.success) return { error: true };

  const realFields = Object.keys(dataPatch).filter((key) => key in merged.data);
  if (z === undefined && realFields.length === 0) return { error: true };

  const set = {};
  const applied = {};
  for (const key of realFields) {
    set[`data.${key}`] = merged.data[key];
    applied[key] = merged.data[key];
  }
  if (z !== undefined) {
    set.z = z;
    applied.z = z;
  }
  return { data: merged.data, z: z ?? current.z, patch: applied, set };
}
