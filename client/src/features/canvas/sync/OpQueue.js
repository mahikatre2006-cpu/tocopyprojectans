import { MAX_OPS_PER_BATCH, OFFLINE_QUEUE_CAP } from "@boardly/shared";
import { newId } from "../ids.js";

/**
 * The changes made on this computer that the server has not confirmed yet (PRD M8-12, M8-15 and
 * the algorithm in section 12.4).
 *
 * A change goes through three places:
 *   unsent     waiting to be sent
 *   inflight   sent in a batch, waiting for the server's answer
 *   (gone)     confirmed, or refused
 *
 * Nothing is lost if the connection drops: batches that were in flight go back to the front of the
 * line, and sending them again is safe because the server treats a repeated create as a retry.
 * This class only keeps the books; BoardSync does the sending.
 */
export class OpQueue {
  constructor({ cap = OFFLINE_QUEUE_CAP } = {}) {
    this.cap = cap;
    this.unsent = []; // [{ opId, op }]
    this.inflight = new Map(); // batchId -> [{ opId, op }]
    this.batchCounter = 0;
  }

  /** How many changes are not confirmed yet. */
  get size() {
    let count = this.unsent.length;
    for (const entries of this.inflight.values()) count += entries.length;
    return count;
  }

  /** Add changes to the end of the line. Returns false when the line is full (they are not kept). */
  enqueue(ops) {
    if (this.size + ops.length > this.cap) return false;
    for (const op of ops) {
      const opId = newId();
      this.unsent.push({ opId, op: { ...op, opId } });
    }
    return true;
  }

  /** Take the next batch (at most 100 changes) to send, or null when nothing is waiting. */
  nextBatch(max = MAX_OPS_PER_BATCH) {
    if (this.unsent.length === 0) return null;
    const entries = this.unsent.splice(0, max);
    this.batchCounter += 1;
    const batchId = `${newId()}-${this.batchCounter}`;
    this.inflight.set(batchId, entries);
    return { batchId, ops: entries.map((entry) => entry.op) };
  }

  /**
   * The server answered a batch. `results` has one entry per change, in the order they were sent.
   * Returns { accepted: [{ op, rev }], rejected: [{ op, reason }] }.
   */
  acknowledge(batchId, results) {
    const entries = this.inflight.get(batchId);
    this.inflight.delete(batchId);
    const accepted = [];
    const rejected = [];
    entries?.forEach((entry, index) => {
      const result = results[index];
      if (result?.status === "ok") accepted.push({ op: entry.op, rev: result.rev });
      else rejected.push({ op: entry.op, reason: result?.reason ?? "UNKNOWN" });
    });
    return { accepted, rejected };
  }

  /** Put one batch back at the front of the line (the answer never came). */
  returnBatch(batchId) {
    const entries = this.inflight.get(batchId);
    if (!entries) return;
    this.inflight.delete(batchId);
    this.unsent.unshift(...entries);
  }

  /** Put changes back at the front of the line, for example ones the server could not save right now. */
  requeue(ops) {
    this.unsent.unshift(...ops.map((op) => ({ opId: op.opId, op })));
  }

  /** The connection dropped: everything in flight goes back to the front, in its original order. */
  returnAllInflight() {
    const back = [...this.inflight.values()].flat();
    this.inflight.clear();
    this.unsent.unshift(...back);
  }

  /**
   * After reconnecting, the board was loaded afresh. Drop the waiting changes that the fresh copy
   * already contains or that no longer make sense (PRD 12.4 step 5):
   *   create          skipped if the server already has that id (our earlier send got through)
   *   update / delete kept only if the element exists (on the server, or created earlier in line)
   * `knownIds` is the set of element ids in the fresh copy.
   */
  reconcile(knownIds) {
    const known = new Set(knownIds);
    this.unsent = this.unsent.filter(({ op }) => {
      if (op.kind === "create") {
        if (known.has(op.id)) return false;
        known.add(op.id);
        return true;
      }
      if (!known.has(op.id)) return false;
      if (op.kind === "delete") known.delete(op.id);
      return true;
    });
  }

  /** Forget everything (the person can no longer edit, or the board is gone). */
  clear() {
    this.unsent = [];
    this.inflight.clear();
  }
}
