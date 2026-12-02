import { drawStroke } from "../engine/renderers.js";
import { newId } from "../ids.js";
import { pickStrokeStyle } from "../styleMapping.js";
import { clampToWorld } from "./shapeDraft.js";
import { buildStroke } from "./simplify.js";
import { Tool } from "./Tool.js";

/** A new point closer than this (screen pixels) to the last kept one is dropped. */
const MIN_POINT_SPACING_PX = 1.5;
/** Safety limit on the raw points of ONE drag (a very long scribble cannot use all memory). */
const MAX_RAW_POINTS = 20_000;

/** Freehand drawing with the current colour, width and opacity. */
export class PenTool extends Tool {
  points = null; // flat [x0, y0, x1, y1, ...] in world units while drawing, else null
  id = null; // the id the stroke will have once it is saved (also used to show it to others)

  get cursor() {
    return "crosshair";
  }

  onPointerDown(event) {
    this.id = newId();
    this.points = [];
    this.addPoints([event.world]);
    this.shareProgress();
    this.context.engine.invalidateOverlay();
  }

  onPointerMove(event) {
    if (!this.points) return;
    this.addPoints(event.points);
    this.shareProgress();
    this.context.engine.invalidateOverlay();
  }

  onPointerUp(event) {
    if (!this.points) return;
    this.addPoints(event.points);
    this.finish();
  }

  onPointerCancel() {
    this.onDeactivate();
  }

  onDeactivate() {
    // A line that was never finished disappears for the others too.
    if (this.points) this.shareProgress({ cancel: true });
    this.points = null;
    this.id = null;
    this.context.engine.invalidateOverlay();
  }

  /** Show other people the line as it grows (they see it before it is saved). */
  shareProgress(options) {
    const { broadcast, getStyle } = this.context;
    broadcast.strokeProgress(this.id, pickStrokeStyle(getStyle()), this.points, options);
  }

  /** Keep the points that are far enough from the previous one; the rest add nothing visible. */
  addPoints(worldPoints) {
    const { zoom } = this.context.engine.getViewport();
    const minSpacing = MIN_POINT_SPACING_PX / zoom;

    for (const point of worldPoints) {
      if (this.points.length / 2 >= MAX_RAW_POINTS) return;
      const x = clampToWorld(point.x);
      const y = clampToWorld(point.y);

      const count = this.points.length;
      if (
        count > 0 &&
        Math.hypot(x - this.points[count - 2], y - this.points[count - 1]) < minSpacing
      ) {
        continue;
      }
      this.points.push(x, y);
    }
  }

  /** Turn the collected points into one new stroke. */
  finish() {
    const { engine, store, getStyle } = this.context;
    const raw = this.points;
    const id = this.id;
    this.shareProgress(raw && raw.length >= 2 ? { end: true } : { cancel: true });
    this.points = null;
    this.id = null;
    engine.invalidateOverlay();
    if (!raw || raw.length < 2) return;

    const style = getStyle();
    const { x, y, points } = buildStroke(raw, engine.getViewport().zoom);
    store.apply([
      {
        kind: "create",
        id,
        type: "stroke",
        z: store.nextZ(),
        data: { x, y, points, color: style.color, width: style.width, opacity: style.opacity },
      },
    ]);
  }

  paint(ctx, view) {
    if (!this.points) return;
    const style = this.context.getStyle();
    // The preview is a stroke whose points are already absolute, so its own position is 0, 0.
    drawStroke(
      ctx,
      {
        x: 0,
        y: 0,
        points: this.points,
        color: style.color,
        width: style.width,
        opacity: style.opacity,
      },
      view,
    );
    ctx.globalAlpha = 1;
  }
}
