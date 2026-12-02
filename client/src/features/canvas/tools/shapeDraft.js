import { WORLD_LIMIT } from "@boardly/shared";

// The geometry of dragging out a shape: from where the pointer went down to where it is now.

/** Shapes smaller than this (in world units) are accidental clicks and are thrown away. */
export const MIN_DRAG = 3;
const SNAP_STEP = Math.PI / 12; // 15 degrees

const round1 = (n) => Math.round(n * 10) / 10;

export const clampToWorld = (n) => Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, n));

/** Keep the same length but turn the direction to the nearest 15 degrees. */
export function snapAngle(dx, dy) {
  const length = Math.hypot(dx, dy);
  if (length === 0) return { dx, dy };
  const angle = Math.round(Math.atan2(dy, dx) / SNAP_STEP) * SNAP_STEP;
  return { dx: length * Math.cos(angle), dy: length * Math.sin(angle) };
}

/**
 * The position and size part of a shape dragged from `start` to `end` (both { x, y } in world units).
 *   rect / ellipse: { x, y, w, h } - always the top-left corner and a positive size.
 *                   Shift makes the sides equal (a square / circle) - the shape grows towards the pointer.
 *   line / arrow:   { x, y, x2, y2 } - the start, and the end measured from the start.
 *                   Shift snaps the angle to 15 degree steps.
 * Returns null when the drag is too small to be a shape.
 */
export function shapeGeometry(kind, start, end, { shift = false } = {}) {
  let dx = end.x - start.x;
  let dy = end.y - start.y;

  if (kind === "line" || kind === "arrow") {
    if (shift) ({ dx, dy } = snapAngle(dx, dy));
    if (Math.hypot(dx, dy) < MIN_DRAG) return null;
    return {
      x: round1(clampToWorld(start.x)),
      y: round1(clampToWorld(start.y)),
      x2: round1(dx),
      y2: round1(dy),
    };
  }

  if (Math.max(Math.abs(dx), Math.abs(dy)) < MIN_DRAG) return null;

  if (shift) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * side;
    dy = Math.sign(dy || 1) * side;
  }

  return {
    x: round1(clampToWorld(Math.min(start.x, start.x + dx))),
    y: round1(clampToWorld(Math.min(start.y, start.y + dy))),
    w: round1(Math.abs(dx)),
    h: round1(Math.abs(dy)),
  };
}
