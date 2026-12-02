import {
  EVENTS,
  MAX_PROGRESS_NUMBERS,
  CURSOR_THROTTLE_MS,
  OP_REJECT_REASONS,
  OP_FLUSH_MS,
  PREVIEW_THROTTLE_MS,
  ROLES,
  STROKE_PROGRESS_MS,
  roleAtLeast,
} from "@boardly/shared";
import { realTimers } from "../../../lib/timers.js";
import { OpQueue } from "./OpQueue.js";
import { createThrottle } from "./throttle.js";

const SWEEP_EVERY_MS = 1_000;
const RESYNC_DELAY_MS = 100;
const RETRY_AFTER_RATE_LIMIT_MS = 1_000;
const RETRY_AFTER_TROUBLE_MS = 2_000;
const DRAIN_TIMEOUT_MS = 3_000;
const CHUNK_STALL_MS = 20_000; // a big board that stops arriving this long is asked for again

// Refusals that go away by themselves: the change is kept and sent again a little later.
const TRY_AGAIN = new Set([OP_REJECT_REASONS.RATE_LIMITED, OP_REJECT_REASONS.PERSIST_FAILED]);

const NOTICES = {
  FORBIDDEN: "You no longer have permission to edit this board.",
  NOT_FOUND: "Someone else deleted something you were changing.",
  CONFLICT: "A change clashed with someone else's and was undone.",
  BOARD_LIMIT: "This board is full - nothing more can be added.",
  VALIDATION: "The server refused one of your changes.",
  PAYLOAD_TOO_LARGE: "That change was too large to send.",
};

const JOIN_ERRORS = {
  NOT_FOUND: "This board does not exist, or you do not have access to it.",
  BOARD_FULL: "This board already has the maximum number of people online.",
};

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Keeps the open board in step with the server (PRD M8-11 ... M8-18).
 *
 *   going out   every change made here is added to the OpQueue, sent in batches (the first one
 *               at once, the rest every 50 ms), and removed when the server confirms it.
 *   coming in   changes other people made are applied to the ElementStore; the lines and drags
 *               they are in the middle of are shown by the GhostLayer.
 *   healing     after a reconnect, or whenever the board and the server seem to disagree, the
 *               board is loaded afresh ("resync") and the changes still waiting are re-applied.
 *
 * The tools never see any of this: they change the ElementStore, and they call broadcast.* to
 * show other people what they are drawing.
 *
 * Options: boardId, role (your starting role), store (ElementStore), ghosts (GhostLayer),
 * client (RealtimeClient), report(partialStatus), onRoleChanged(role), onRenamed(name),
 * onClosed("deleted" | "removed"), timers, browser.
 * Optional (M9): presence (PresenceTracker) and cursors (CursorState) - who is here and where
 * their pointers are. Without them those messages are simply ignored.
 */
export class BoardSync {
  constructor({
    boardId,
    role,
    store,
    ghosts,
    client,
    report = () => {},
    onRoleChanged = () => {},
    onRenamed = () => {},
    onClosed = () => {},
    onRemote = () => {},
    presence = null,
    cursors = null,
    timers = realTimers,
    browser = typeof window === "undefined" ? null : window,
  }) {
    Object.assign(this, {
      boardId,
      role,
      store,
      ghosts,
      client,
      report,
      onRoleChanged,
      onRenamed,
      onClosed,
      onRemote,
      presence,
      cursors,
      timers,
      browser,
    });

    this.queue = new OpQueue();
    this.revs = new Map(); // element id -> the newest revision we know of
    this.joined = false; // true once the board has been loaded on this connection
    this.joining = false;
    this.joinAgain = false;
    this.loading = null; // while the board is arriving: { buffered, snapshotId, ids, stall }
    this.muted = false; // true while we re-apply our own waiting changes (they are already queued)
    this.closing = false;
    this.stopped = false; // the board cannot be opened at all
    this.unsubscribers = [];
    this.laterTimers = new Set();
    this.streams = new Map(); // id -> a stroke we are drawing: { style, points, sent, seq, started }
    this.latestPreview = null;
    this.latestCursor = null; // { x, y } not yet sent
    this.lastSentCursor = null;

    this.flushThrottle = createThrottle(() => this.flush(), OP_FLUSH_MS, timers);
    this.progressThrottle = createThrottle(() => this.sendProgress(), STROKE_PROGRESS_MS, timers);
    this.previewThrottle = createThrottle(() => this.sendPreview(), PREVIEW_THROTTLE_MS, timers);
    this.cursorThrottle = createThrottle(() => this.sendCursor(), CURSOR_THROTTLE_MS, timers);

    // What the drawing tools call to show other people what is happening.
    this.broadcast = {
      strokeProgress: (id, style, points, options) =>
        this.strokeProgress(id, style, points, options),
      elementPreview: (id, patch) => this.elementPreview(id, patch),
      elementPreviewEnd: (restore) => this.elementPreviewEnd(restore),
      cursor: (world) => this.cursorMoved(world),
      cursorLeave: () => this.cursorLeft(),
    };

    // A hidden tab stops sharing its pointer, so a forgotten tab does not leave a cursor behind.
    this.onVisibility = () => {
      if (this.browser?.document?.visibilityState === "hidden") this.cursorLeft();
    };

    this.onUnload = (event) => {
      if (this.queue.size === 0) return;
      this.flush(); // one last try
      event.preventDefault(); // makes the browser ask "leave this page?"
      event.returnValue = "";
    };
  }

  get canEdit() {
    return roleAtLeast(this.role, ROLES.EDITOR);
  }

  // --- start and stop -----------------------------------------------------------------------------

  start() {
    const { client, store } = this;
    this.unsubscribers = [
      store.subscribe((change) => this.onStoreChange(change)),
      client.on("state", (state) => this.onConnectionState(state)),
      client.on("connect", () => this.join()),
      client.on(EVENTS.OPS_APPLIED, (message) => this.onApplied(message)),
      client.on(EVENTS.STROKE_PROGRESS, (message) => this.ghosts.progress(message)),
      client.on(EVENTS.ELEMENT_PREVIEW, (message) => this.onPreview(message)),
      client.on(EVENTS.BOARD_RESYNC, () => this.resync()),
      client.on(EVENTS.BOARD_SNAPSHOT_CHUNK, (message) => this.onChunk(message)),
      client.on(EVENTS.BOARD_RENAMED, ({ name }) => this.onRenamed(name)),
      client.on(EVENTS.BOARD_DELETED, () => this.onGone("deleted")),
      client.on(EVENTS.MEMBER_REMOVED, () => this.onGone("removed")),
      client.on(EVENTS.MEMBER_ROLE_CHANGED, ({ role }) => this.setRole(role)),
      client.on(EVENTS.PRESENCE_JOIN, (person) => this.presence?.joined(person)),
      client.on(EVENTS.PRESENCE_LEAVE, ({ userId }) => this.onPersonLeft(userId)),
      client.on(EVENTS.PRESENCE_ROLE, ({ userId, role }) => this.presence?.role(userId, role)),
      client.on(EVENTS.CURSOR_UPDATE, ({ userId, x, y }) => this.cursors?.move(userId, x, y)),
      client.on(EVENTS.CURSOR_LEAVE, ({ userId }) => this.cursors?.remove(userId)),
    ];
    this.sweepTimer = this.timers.setInterval(() => this.ghosts.sweep(), SWEEP_EVERY_MS);
    this.browser?.addEventListener("beforeunload", this.onUnload);
    this.browser?.document?.addEventListener("visibilitychange", this.onVisibility);

    this.report({ phase: "joining", connection: client.state, pending: 0, notice: null });
    client.connect();
  }

  /**
   * Stop syncing. Changes still waiting get a few seconds to be confirmed first, so leaving the
   * page right after drawing does not lose the last stroke.
   */
  destroy() {
    if (this.closing) return;
    this.closing = true;
    this.unsubscribers.forEach((stop) => stop());
    this.unsubscribers = [];
    this.timers.clearInterval(this.sweepTimer);
    this.browser?.removeEventListener("beforeunload", this.onUnload);
    this.browser?.document?.removeEventListener("visibilitychange", this.onVisibility);
    this.laterTimers.forEach((timer) => this.timers.clear(timer));
    this.laterTimers.clear();
    [this.flushThrottle, this.progressThrottle, this.previewThrottle, this.cursorThrottle].forEach(
      (throttle) => throttle.cancel(),
    );

    if (this.queue.size > 0 && this.joined && this.client.connected) {
      this.flush();
      this.drainTimer = this.timers.set(() => this.finish(), DRAIN_TIMEOUT_MS);
    } else {
      this.finish();
    }
  }

  finish() {
    if (this.drainTimer) this.timers.clear(this.drainTimer);
    this.client.close();
  }

  /** Run `task` after a delay, unless we have been shut down by then. */
  later(task, ms) {
    const timer = this.timers.set(() => {
      this.laterTimers.delete(timer);
      if (!this.closing) task();
    }, ms);
    this.laterTimers.add(timer);
  }

  // --- the connection -----------------------------------------------------------------------------

  onConnectionState(state) {
    this.report({ connection: state });
    if (state !== "connected") {
      // Changes we sent but never heard back about will be sent again after reconnecting.
      this.joined = false;
      this.abandonLoading(); // a half-received board is useless: the reconnect loads it afresh
      this.queue.returnAllInflight();
      this.report({ pending: this.queue.size });
    }
  }

  /** Load the board. Runs again if another load was asked for while one was in progress. */
  async join() {
    if (this.joining) {
      this.joinAgain = true;
      return;
    }
    this.joining = true;
    try {
      do {
        this.joinAgain = false;
        await this.joinOnce();
      } while (this.joinAgain && !this.closing && !this.stopped);
    } finally {
      this.joining = false;
    }
  }

  async joinOnce() {
    // From now until the board has arrived, changes other people make are only collected: the
    // server already counts us in the room, but the board they apply to is not here yet.
    this.abandonLoading();
    this.loading = { buffered: [], snapshotId: null, ids: new Set(), stall: null };
    const loading = this.loading;

    let reply;
    try {
      reply = await this.client.joinBoard(this.boardId);
    } catch {
      // No answer in time. If the line is still up, try again shortly.
      if (this.loading === loading) this.abandonLoading();
      if (this.client.connected) this.later(() => this.join(), RETRY_AFTER_TROUBLE_MS);
      return;
    }
    if (this.closing || this.loading !== loading) return; // shut down, or a newer load took over

    if (!reply?.ok) {
      this.abandonLoading();
      this.stopped = true;
      const error = JOIN_ERRORS[reply?.code] ?? "The board could not be opened.";
      this.report({ phase: "error", error });
      return;
    }

    if (reply.snapshot?.more) {
      // A big board: this reply holds the first part, the rest follows in chunks.
      loading.snapshotId = reply.snapshot.id;
      loading.total = reply.snapshot.total;
      loading.role = reply.role;
      this.beginSnapshot(reply);
      this.noteChunkProgress();
      return;
    }
    this.beginSnapshot(reply);
    this.finishSnapshot(reply.role);
  }

  /** Forget a board load that is under way (the connection dropped, or a newer load starts). */
  abandonLoading() {
    if (this.loading?.stall) this.timers.clear(this.loading.stall);
    this.loading = null;
  }

  /**
   * The server's copy of the board (or its first part) arrived. It replaces ours: it is the truth.
   * Whether the board is complete yet is decided by the caller.
   */
  beginSnapshot(reply) {
    this.revs = new Map(reply.elements.map((element) => [element.id, element.rev]));
    for (const element of reply.elements) this.loading.ids.add(element.id);
    this.ghosts.clear();
    this.cursors?.clear();
    this.presence?.reset(reply.you, reply.presence ?? []);
    this.store.replaceAll(reply.elements.map(({ id, type, z, data }) => ({ id, type, z, data })));
  }

  /** A further part of a big board (PRD M10-03). Chunks of an older load are ignored. */
  onChunk({ snapshotId, elements, last }) {
    const loading = this.loading;
    if (!loading || loading.snapshotId !== snapshotId) return;

    const creates = [];
    for (const { id, type, z, data, rev } of elements) {
      loading.ids.add(id);
      if ((this.revs.get(id) ?? 0) < rev) this.revs.set(id, rev);
      creates.push({ kind: "create", id, type, z, data });
    }
    this.store.applyRemote(creates); // shown straight away: the board fills in as it arrives

    if (last) {
      this.finishSnapshot(loading.role);
    } else {
      this.noteChunkProgress();
    }
  }

  /** Tell the screen how far a big board has got, and ask again if it stops arriving. */
  noteChunkProgress() {
    const loading = this.loading;
    if (!loading) return;
    this.report({ phase: "joining", loaded: loading.ids.size, total: loading.total });
    if (loading.stall) this.timers.clear(loading.stall);
    loading.stall = this.timers.set(() => {
      if (this.loading === loading) {
        this.abandonLoading();
        this.resync();
      }
    }, CHUNK_STALL_MS);
  }

  /**
   * The whole board is here. Now, in this order (PRD 12.4):
   *   1. the changes other people made while it was loading (the ones it does not already contain),
   *   2. the changes we still owe the server, shown again on top and then sent - they come last
   *      because they will reach the server after everything the others did.
   */
  finishSnapshot(role) {
    const { buffered, ids } = this.loading;
    this.abandonLoading();
    if (role !== this.role) this.setRole(role);

    // old news is skipped by revision; silent: it is not new, so nothing is announced
    for (const message of buffered) this.onApplied(message, { silent: true });

    this.queue.returnAllInflight();
    // What the server has: the board it sent, changed by the news held back meanwhile. (The store
    // itself also holds our own unsent changes, so it cannot be used for this.)
    const onServer = new Set(ids);
    for (const { ops } of buffered) {
      for (const op of ops) {
        if (op.kind === "delete") onServer.delete(op.id);
        else if (op.kind === "create") onServer.add(op.id);
      }
    }
    this.queue.reconcile(onServer);
    this.muted = true;
    try {
      this.store.apply(
        this.queue.unsent.map((entry) => entry.op),
        { track: false }, // showing waiting changes again is not a new undo step
      );
    } finally {
      this.muted = false;
    }

    this.joined = true;
    this.report({ phase: "ready", error: null, pending: this.queue.size, loaded: 0, total: 0 });
    this.flush();
  }

  /** Try to reconnect right now (the person has signed in again after the session ran out). */
  reconnect() {
    this.client.retryNow?.();
  }

  /** Load the board again soon (once, however many reasons arrive at the same time). */
  resync() {
    if (this.resyncPending || this.closing) return;
    this.resyncPending = true;
    this.later(() => {
      this.resyncPending = false;
      if (this.client.connected) this.join();
    }, RESYNC_DELAY_MS);
  }

  // --- going out ----------------------------------------------------------------------------------

  onStoreChange(change) {
    if (change.reset || change.origin === "remote" || this.muted || this.closing) return;
    if (!this.canEdit) return;

    if (!this.queue.enqueue(change.ops)) {
      this.report({
        notice: "Too many changes are waiting to sync. Reconnect before drawing more.",
      });
      return;
    }
    this.report({ pending: this.queue.size });
    this.flushThrottle.call();
  }

  /** Send everything that is waiting, in batches. */
  flush() {
    if (!this.joined || !this.client.connected || !this.canEdit) return;
    for (let batch = this.queue.nextBatch(); batch; batch = this.queue.nextBatch()) {
      this.send(batch);
    }
  }

  send({ batchId, ops }) {
    this.client
      .submitOps(this.boardId, batchId, ops)
      .then((reply) => this.onAck(batchId, reply))
      .catch(() => {
        // No answer in time: put the batch back and try again. Sending it twice is safe.
        this.queue.returnBatch(batchId);
        if (!this.closing) this.later(() => this.flush(), RETRY_AFTER_TROUBLE_MS);
      });
  }

  onAck(batchId, reply) {
    if (!reply?.ok) {
      // The server does not think we are on this board (for example it was restarted).
      if (reply?.code === "NOT_JOINED") {
        this.queue.returnBatch(batchId);
        this.resync();
      } else {
        this.queue.acknowledge(batchId, []);
        this.report({ notice: NOTICES.VALIDATION });
      }
      this.report({ pending: this.queue.size });
      return;
    }

    const { accepted, rejected } = this.queue.acknowledge(batchId, reply.results);
    for (const { op, rev } of accepted) {
      if (op.kind !== "delete" && rev !== undefined) {
        this.revs.set(op.id, Math.max(rev, this.revs.get(op.id) ?? 0));
      }
    }
    if (this.closing) {
      if (this.queue.size === 0) this.finish();
      return;
    }
    if (rejected.length > 0) this.handleRejected(rejected);
    this.report({ pending: this.queue.size });
  }

  /** Some changes were refused: retry the ones that may work later, undo the rest by reloading. */
  handleRejected(rejected) {
    const again = rejected.filter(({ reason }) => TRY_AGAIN.has(reason));
    const refused = rejected.filter(({ reason }) => !TRY_AGAIN.has(reason));

    if (again.length > 0) {
      this.queue.requeue(again.map(({ op }) => op));
      const slow = again.some(({ reason }) => reason === OP_REJECT_REASONS.RATE_LIMITED);
      this.later(() => this.flush(), slow ? RETRY_AFTER_RATE_LIMIT_MS : RETRY_AFTER_TROUBLE_MS);
    }
    if (refused.length > 0) {
      const notice = NOTICES[refused[0].reason] ?? "A change could not be saved.";
      this.report({ notice });
      this.resync(); // the fresh copy from the server undoes whatever was refused
    }
  }

  // --- coming in ----------------------------------------------------------------------------------

  onApplied(message, { silent = false } = {}) {
    // While the board is still arriving, hold the news back (finishSnapshot applies it).
    if (this.loading) {
      this.loading.buffered.push(message);
      return;
    }
    const { ops } = message;
    const fresh = ops.filter((op) => {
      if (op.kind === "delete") {
        this.revs.delete(op.id);
        return true;
      }
      if ((this.revs.get(op.id) ?? 0) >= op.rev) return false; // we already have this or newer
      this.revs.set(op.id, op.rev);
      return true;
    });

    const { missing } = this.store.applyRemote(fresh);
    for (const op of fresh) this.ghosts.forget(op.id);
    if (missing.length > 0) this.resync(); // an update for something we do not have: we drifted
    if (!silent && fresh.length > 0) this.onRemote({ by: message.by, ops: fresh });
  }

  onPreview(message) {
    if (message.kind === "patch") this.ghosts.preview(message);
  }

  setRole(role) {
    const couldEdit = this.canEdit;
    this.role = role;
    if (couldEdit && !this.canEdit) {
      this.queue.clear();
      this.report({ pending: 0 });
    }
    this.onRoleChanged(role);
  }

  onPersonLeft(userId) {
    this.presence?.left(userId);
    this.cursors?.remove(userId);
  }

  onGone(reason) {
    this.queue.clear();
    this.report({ pending: 0 });
    this.onClosed(reason);
  }

  // --- showing others what we are doing (never saved, may be dropped) -----------------------------

  /** Pointers are shared by every member, viewers included. */
  canShareCursor() {
    return this.joined && !this.closing && this.browser?.document?.visibilityState !== "hidden";
  }

  /** The pointer moved to this world position. Sent at most every 40 ms, and only if it really moved. */
  cursorMoved({ x, y }) {
    if (!this.canShareCursor()) return;
    this.latestCursor = { x: round1(x), y: round1(y) };
    this.cursorThrottle.call();
  }

  sendCursor() {
    const cursor = this.latestCursor;
    this.latestCursor = null;
    if (!cursor) return;
    const last = this.lastSentCursor;
    if (last && last.x === cursor.x && last.y === cursor.y) return;
    this.lastSentCursor = cursor;
    this.client.sendVolatile(EVENTS.CURSOR_MOVE, { boardId: this.boardId, ...cursor });
  }

  /** The pointer left the board (or the tab was hidden). */
  cursorLeft() {
    this.cursorThrottle.cancel();
    this.latestCursor = null;
    this.lastSentCursor = null; // the next move must be sent even if it is the same spot
    if (this.joined && !this.closing) {
      this.client.sendVolatile(EVENTS.CURSOR_LEAVE, { boardId: this.boardId });
    }
  }

  canBroadcast() {
    return this.joined && this.canEdit && !this.closing;
  }

  strokeProgress(id, style, points, { end = false, cancel = false } = {}) {
    if (!this.canBroadcast()) return;
    const stream = this.streams.get(id) ?? { sent: 0, seq: 0, started: false };
    Object.assign(stream, { style, points, end, cancel });
    this.streams.set(id, stream);

    if (end || cancel) {
      this.progressThrottle.cancel();
      this.sendProgress();
    } else {
      this.progressThrottle.call();
    }
  }

  /** Send the points added since last time, in messages that stay under the size limit. */
  sendProgress() {
    for (const [id, stream] of this.streams) {
      const { style, points, end, cancel } = stream;
      if (points.length === stream.sent && !end && !cancel) continue;

      let from = stream.sent;
      do {
        const to = Math.min(from + MAX_PROGRESS_NUMBERS, points.length);
        const last = to === points.length;
        const message = {
          boardId: this.boardId,
          id,
          style,
          pts: points.slice(from, to).map(round1),
          seq: stream.seq,
        };
        stream.seq += 1;
        if (!stream.started) {
          message.start = true;
          stream.started = true;
        }
        if (last && end) message.end = true;
        if (last && cancel) message.cancel = true;
        this.client.sendVolatile(EVENTS.STROKE_PROGRESS, message);
        from = to;
      } while (from < points.length);

      stream.sent = points.length;
      if (end || cancel) this.streams.delete(id);
    }
  }

  elementPreview(id, patch) {
    if (!this.canBroadcast()) return;
    this.latestPreview = { id, patch };
    this.previewThrottle.call();
  }

  /**
   * The drag or resize is over. Normally the committed change follows on its own; when the drag
   * was cancelled, `restore` ({ id, patch }) is sent at once so the others see the element go back.
   */
  elementPreviewEnd(restore) {
    this.previewThrottle.cancel();
    this.latestPreview = restore ?? null;
    if (restore && this.canBroadcast()) this.sendPreview();
    this.latestPreview = null;
  }

  sendPreview() {
    if (!this.latestPreview) return;
    const { id, patch } = this.latestPreview;
    this.latestPreview = null;
    this.client.sendVolatile(EVENTS.ELEMENT_PREVIEW, {
      boardId: this.boardId,
      id,
      kind: "patch",
      patch,
    });
  }
}
