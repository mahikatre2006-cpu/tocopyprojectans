import { CANVAS_THEME } from "../engine/theme.js";
import { Tool } from "./Tool.js";

/** The eraser's reach, in screen pixels (so it feels the same at every zoom). */
export const ERASER_RADIUS_PX = 10;

/**
 * Press and drag over elements to remove them. Everything the ring touches fades while you drag;
 * when you let go, all of it is deleted in ONE batch (so a single undo will bring it all back).
 *
 * Fast drags would jump over thin lines if only the reported points were checked, so every step
 * between two points is checked too.
 */
export class EraserTool extends Tool {
  marked = null; // Set of ids touched during this drag, or null when not dragging
  last = null; // the previous point of the drag (world)
  hover = null; // where to draw the ring (world)

  get cursor() {
    return "none"; // the ring drawn in paint() is the cursor
  }

  onPointerDown(event) {
    this.marked = new Set();
    this.last = null;
    this.hover = event.world;
    this.sweep([event.world]);
  }

  onPointerMove(event) {
    if (!this.marked) return;
    this.hover = event.world;
    this.sweep(event.points);
  }

  onPointerUp(event) {
    if (!this.marked) return;
    this.sweep(event.points);
    const ids = [...this.marked];
    this.reset();
    if (ids.length > 0) this.context.store.apply(ids.map((id) => ({ kind: "delete", id })));
  }

  onPointerCancel() {
    this.reset();
  }

  onDeactivate() {
    this.reset();
    this.hover = null;
    this.context.engine.invalidateOverlay();
  }

  onHover(event) {
    this.hover = event.world;
    this.context.engine.invalidateOverlay();
  }

  onLeave() {
    this.hover = null;
    this.context.engine.invalidateOverlay();
  }

  /** Forget the drag and show everything normally again. */
  reset() {
    this.marked = null;
    this.last = null;
    this.context.engine.setDimmed([]);
    this.context.engine.invalidateOverlay();
  }

  /** Mark everything touched by the ring along the path through `points`. */
  sweep(points) {
    const { engine } = this.context;
    const before = this.marked.size;
    // Step at most half a ring radius at a time, so no element can slip between two checks.
    const step = ERASER_RADIUS_PX / 2 / engine.getViewport().zoom;

    for (const point of points) {
      const from = this.last ?? point;
      const distance = Math.hypot(point.x - from.x, point.y - from.y);
      const steps = Math.max(1, Math.ceil(distance / step));

      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const spot = { x: from.x + (point.x - from.x) * t, y: from.y + (point.y - from.y) * t };
        for (const element of engine.hitTestAll(spot, { tolerancePx: ERASER_RADIUS_PX })) {
          this.marked.add(element.id);
        }
      }
      this.last = point;
    }

    if (this.marked.size !== before) engine.setDimmed([...this.marked]);
    engine.invalidateOverlay();
  }

  paint(ctx, view) {
    if (!this.hover) return;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = CANVAS_THEME.eraserRing;
    ctx.lineWidth = 1.5 / view.zoom;
    ctx.beginPath();
    ctx.arc(this.hover.x, this.hover.y, ERASER_RADIUS_PX / view.zoom, 0, Math.PI * 2);
    ctx.stroke();
  }
}
