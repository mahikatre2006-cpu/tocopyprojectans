import { GHOST_STROKE_TIMEOUT_MS, PREVIEW_TIMEOUT_MS } from "@boardly/shared";
import { drawStroke } from "../engine/renderers.js";

/**
 * What other people are doing RIGHT NOW but have not finished (PRD M8-05, M8-14):
 *   ghost strokes   a line somebody is still drawing, shown as it grows
 *   previews        an element somebody is dragging or resizing, shown at its new place
 *
 * Neither is real until the person lets go: then the saved element arrives and replaces the ghost
 * (forget(id)). If nothing more is heard for a few seconds - they lost their connection, or gave
 * up - sweep() throws the ghost away so nothing is left hanging on the board.
 */
export class GhostLayer {
  constructor({ engine, store, now = Date.now }) {
    this.engine = engine;
    this.store = store;
    this.now = now;
    this.strokes = new Map(); // `${by}:${id}` -> { id, by, style, points: [x, y, ...], touched }
    this.previews = new Map(); // id -> { patch, touched }
  }

  get size() {
    return this.strokes.size + this.previews.size;
  }

  // --- strokes ------------------------------------------------------------------------------------

  /** A stroke:progress message: the newest points of somebody's line. */
  progress({ id, by, style, pts, start, cancel }) {
    const key = `${by}:${id}`;
    if (cancel) {
      this.drop(key);
      return;
    }
    // A late message for a line that is already saved must not bring a second copy back.
    if (this.store.has(id)) return;

    let ghost = this.strokes.get(key);
    if (!ghost || start) {
      ghost = { id, by, style, points: [] };
      this.strokes.set(key, ghost);
    }
    ghost.style = style;
    ghost.points.push(...pts);
    ghost.touched = this.now();
    this.engine.invalidateOverlay();
  }

  drop(key) {
    if (this.strokes.delete(key)) this.engine.invalidateOverlay();
  }

  // --- drag / resize previews ---------------------------------------------------------------------

  /** An element:preview message: show the element with `patch` applied, without storing it. */
  preview({ id, patch }) {
    const element = this.store.get(id);
    if (!element || !patch) return;
    this.previews.set(id, { patch, touched: this.now() });
    const { z, ...dataPatch } = patch;
    this.engine.upsert({ ...element, z: z ?? element.z, data: { ...element.data, ...dataPatch } });
  }

  clearPreview(id) {
    if (!this.previews.delete(id)) return;
    const element = this.store.get(id);
    if (element) this.engine.upsert(element);
    else this.engine.remove(id);
  }

  // --- finishing -----------------------------------------------------------------------------------

  /** The real element with this id arrived (or was deleted): its ghost and preview are done. */
  forget(id) {
    for (const [key, ghost] of this.strokes) if (ghost.id === id) this.strokes.delete(key);
    this.previews.delete(id);
    this.engine.invalidateOverlay();
  }

  /** Throw away ghosts and previews that have not been heard from lately. */
  sweep() {
    const now = this.now();
    for (const [key, ghost] of this.strokes) {
      if (now - ghost.touched > GHOST_STROKE_TIMEOUT_MS) this.drop(key);
    }
    for (const [id, preview] of this.previews) {
      if (now - preview.touched > PREVIEW_TIMEOUT_MS) this.clearPreview(id);
    }
  }

  /** Everything is stale (the board was loaded afresh). */
  clear() {
    this.strokes.clear();
    this.previews.clear();
    this.engine.invalidateOverlay();
  }

  /** Overlay painter: the ghost strokes, in the world coordinates the engine sets up. */
  paint = (ctx, view) => {
    for (const ghost of this.strokes.values()) {
      // The points are already absolute, so the stroke itself sits at 0, 0 (like the Pen preview).
      drawStroke(ctx, { x: 0, y: 0, points: ghost.points, ...ghost.style }, view);
    }
    ctx.globalAlpha = 1;
  };
}
