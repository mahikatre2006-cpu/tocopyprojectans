import { NOTE_SIZE_MAX, NOTE_SIZE_MIN, TEXT_WIDTH_MAX } from "@boardly/shared";
import { normalizedBox } from "../engine/geometry.js";
import { clampToWorld, snapAngle } from "./shapeDraft.js";

// Resize handles of the selected element: where they are, and what a drag of one of them changes.
// Everything is in world units. (The overlay draws them a fixed size on SCREEN, so they stay easy
// to grab at every zoom.)

/** Smallest size a resized rectangle, ellipse or text width may have. */
export const MIN_SIZE = 10;

const round1 = (n) => Math.round(n * 10) / 10;

const isLine = (element) =>
  element.type === "shape" && (element.data.kind === "line" || element.data.kind === "arrow");
const isBox = (element) =>
  element.type === "note" || (element.type === "shape" && !isLine(element));

/**
 * The handles to show for an element: [{ id, x, y }].
 *   rectangle, ellipse, note: eight (corners and edge middles), ids "nw" "n" "ne" "e" "se" "s" "sw" "w"
 *   line, arrow:              two, ids "start" and "end"
 *   text:                     one on the right edge, id "e" (it sets the width the text wraps at)
 *   stroke:                   none (strokes can be moved and deleted, not resized)
 * `bounds` is the element's bounding rectangle (needed for text, which has no fixed size).
 */
export function handlesFor(element, bounds) {
  const { data } = element;

  if (isLine(element)) {
    return [
      { id: "start", x: data.x, y: data.y },
      { id: "end", x: data.x + data.x2, y: data.y + data.y2 },
    ];
  }

  if (element.type === "text") {
    return [{ id: "e", x: bounds.maxX, y: (bounds.minY + bounds.maxY) / 2 }];
  }

  if (isBox(element)) {
    const box = element.type === "note" ? data : normalizedBox(data);
    const { x, y, w, h } = box;
    return [
      { id: "nw", x, y },
      { id: "n", x: x + w / 2, y },
      { id: "ne", x: x + w, y },
      { id: "e", x: x + w, y: y + h / 2 },
      { id: "se", x: x + w, y: y + h },
      { id: "s", x: x + w / 2, y: y + h },
      { id: "sw", x, y: y + h },
      { id: "w", x, y: y + h / 2 },
    ];
  }

  return [];
}

/** The handle under a world point, if any. `reach` is the hit radius in world units. */
export function handleAt(handles, point, reach) {
  let best = null;
  let bestDistance = reach;
  for (const handle of handles) {
    const distance = Math.hypot(handle.x - point.x, handle.y - point.y);
    if (distance <= bestDistance) {
      best = handle;
      bestDistance = distance;
    }
  }
  return best;
}

/** Move the sides named in `handle` to `point`, keeping the opposite sides still and the size within [min, max]. */
function resizeBox(box, handle, point, min, max) {
  let left = box.x;
  let top = box.y;
  let right = box.x + box.w;
  let bottom = box.y + box.h;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

  if (handle.includes("w")) left = clamp(point.x, right - max, right - min);
  if (handle.includes("e")) right = clamp(point.x, left + min, left + max);
  if (handle.includes("n")) top = clamp(point.y, bottom - max, bottom - min);
  if (handle.includes("s")) bottom = clamp(point.y, top + min, top + max);

  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * What dragging `handleId` to `point` changes, as an update patch - or null if it cannot apply.
 * `original` is the element as it was when the drag began. `shift` snaps a line's angle to 15 degrees.
 */
export function resizePatch(original, handleId, point, { shift = false } = {}) {
  const { data } = original;
  const px = clampToWorld(point.x);
  const py = clampToWorld(point.y);

  if (isLine(original)) {
    if (handleId === "end") {
      let dx = px - data.x;
      let dy = py - data.y;
      if (shift) ({ dx, dy } = snapAngle(dx, dy));
      return { x2: round1(dx), y2: round1(dy) };
    }
    if (handleId === "start") {
      const endX = data.x + data.x2;
      const endY = data.y + data.y2;
      let dx = endX - px;
      let dy = endY - py;
      if (shift) ({ dx, dy } = snapAngle(dx, dy));
      // `dx, dy` run from the new start to the (fixed) end.
      return { x: round1(endX - dx), y: round1(endY - dy), x2: round1(dx), y2: round1(dy) };
    }
    return null;
  }

  if (original.type === "text") {
    if (handleId !== "e") return null;
    const width = Math.max(MIN_SIZE * 2, Math.min(TEXT_WIDTH_MAX, px - data.x));
    return { w: round1(width) };
  }

  if (isBox(original)) {
    const isNote = original.type === "note";
    const box = isNote ? data : normalizedBox(data);
    const min = isNote ? NOTE_SIZE_MIN : MIN_SIZE;
    const max = isNote ? NOTE_SIZE_MAX : Infinity;
    const next = resizeBox(box, handleId, { x: px, y: py }, min, max);
    return { x: round1(next.x), y: round1(next.y), w: round1(next.w), h: round1(next.h) };
  }

  return null;
}
