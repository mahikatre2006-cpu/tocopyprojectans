import { drawShape } from "../engine/renderers.js";
import { newId } from "../ids.js";
import { clampToWorld, shapeGeometry } from "./shapeDraft.js";
import { Tool } from "./Tool.js";

/**
 * Drag to draw a rectangle, ellipse, line or arrow. One class for all four: only `kind` differs.
 * Shift makes a square / circle, or snaps a line to 15 degree steps.
 */
export class ShapeTool extends Tool {
  start = null; // where the drag began (world)
  end = null; // where it is now
  shift = false;

  constructor(context, kind) {
    super(context);
    this.kind = kind;
  }

  get cursor() {
    return "crosshair";
  }

  onPointerDown(event) {
    this.start = { x: clampToWorld(event.world.x), y: clampToWorld(event.world.y) };
    this.end = this.start;
    this.shift = event.shiftKey;
    this.context.engine.invalidateOverlay();
  }

  onPointerMove(event) {
    if (!this.start) return;
    this.end = event.world;
    this.shift = event.shiftKey;
    this.context.engine.invalidateOverlay();
  }

  onPointerUp(event) {
    if (!this.start) return;
    this.end = event.world;
    this.shift = event.shiftKey;

    const data = this.currentData();
    this.onDeactivate();
    if (!data) return; // too small: an accidental click, not a shape

    const { store } = this.context;
    store.apply([{ kind: "create", id: newId(), type: "shape", z: store.nextZ(), data }]);
  }

  onPointerCancel() {
    this.onDeactivate();
  }

  onDeactivate() {
    this.start = null;
    this.end = null;
    this.context.engine.invalidateOverlay();
  }

  /** The element data for the current drag, or null when it is too small. */
  currentData() {
    if (!this.start) return null;
    const geometry = shapeGeometry(this.kind, this.start, this.end, { shift: this.shift });
    if (!geometry) return null;

    const style = this.context.getStyle();
    const hasFill = this.kind === "rect" || this.kind === "ellipse";
    return {
      kind: this.kind,
      w: 0,
      h: 0,
      x2: 0,
      y2: 0,
      ...geometry,
      stroke: style.color,
      strokeWidth: style.width,
      fill: hasFill ? style.fill : null,
    };
  }

  paint(ctx, view) {
    const data = this.currentData();
    if (!data) return;
    drawShape(ctx, data, view);
    ctx.globalAlpha = 1;
  }
}
