import { CURSOR_IDLE_HIDE_MS } from "@boardly/shared";

const SMOOTHING_MS = 60; // a cursor catches up with its newest position in about this long
const SETTLED_DISTANCE = 0.05; // closer than this (world units) counts as arrived

/**
 * Where other people's pointers are, as the layer on top of the board needs them (PRD M9-03/04).
 * No DOM and no timers in here, so it is easy to test: the CursorLayer feeds it the server's
 * messages and asks it, once per animation frame, where each cursor should be drawn.
 *
 * Each cursor has a TARGET (the newest position received) and a SHOWN position that glides toward
 * it, so a cursor moves smoothly even though positions arrive only about 25 times a second.
 */
export class CursorState {
  constructor({ now = Date.now, idleHideMs = CURSOR_IDLE_HIDE_MS, reducedMotion = false } = {}) {
    this.now = now;
    this.smoothingMs = reducedMotion ? 0 : SMOOTHING_MS;
    this.idleHideMs = idleHideMs;
    this.cursors = new Map(); // userId -> { x, y, targetX, targetY, lastSeen }
    this.listeners = new Set();
  }

  /** People who ask for less motion see cursors jump to their newest position instead of gliding. */
  setReducedMotion(on) {
    this.smoothingMs = on ? 0 : SMOOTHING_MS;
  }

  /** Be told when something changed (the layer starts its animation loop). Returns a stop function. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  wake() {
    this.listeners.forEach((listener) => listener());
  }

  get size() {
    return this.cursors.size;
  }

  /** A cursor:update message. The first position is shown at once; later ones are glided to. */
  move(userId, x, y) {
    const cursor = this.cursors.get(userId);
    if (cursor) Object.assign(cursor, { targetX: x, targetY: y, lastSeen: this.now() });
    else this.cursors.set(userId, { x, y, targetX: x, targetY: y, lastSeen: this.now() });
    this.wake();
  }

  /** The pointer left the board, or the person did. */
  remove(userId) {
    if (this.cursors.delete(userId)) this.wake();
  }

  clear() {
    this.cursors.clear();
    this.wake();
  }

  /** Is this cursor worth showing? A pointer that has not moved for a few seconds fades out. */
  isVisible(userId) {
    const cursor = this.cursors.get(userId);
    return Boolean(cursor) && this.now() - cursor.lastSeen < this.idleHideMs;
  }

  /**
   * Move every cursor a little closer to its target. `elapsedMs` is the time since the last frame.
   * Returns true while anything is still moving or still visible (the loop keeps running).
   */
  step(elapsedMs) {
    // Exponential smoothing: frame-rate independent, and ~95% of the way after SMOOTHING_MS.
    const share = this.smoothingMs <= 0 ? 1 : 1 - Math.exp(-elapsedMs / (this.smoothingMs / 3));
    let active = false;
    for (const [userId, cursor] of this.cursors) {
      const dx = cursor.targetX - cursor.x;
      const dy = cursor.targetY - cursor.y;
      if (Math.abs(dx) > SETTLED_DISTANCE || Math.abs(dy) > SETTLED_DISTANCE) {
        cursor.x += dx * share;
        cursor.y += dy * share;
        active = true;
      } else {
        cursor.x = cursor.targetX;
        cursor.y = cursor.targetY;
      }
      if (this.isVisible(userId)) active = true;
    }
    return active;
  }
}
