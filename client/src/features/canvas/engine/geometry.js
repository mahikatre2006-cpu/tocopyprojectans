// Small pure geometry helpers used by the canvas engine: rectangles, distances, and the bounding
// box of every kind of element.
//
// A rectangle is { minX, minY, maxX, maxY } in world coordinates.
// An element is { id, type, z, data } where `type` is "stroke" | "shape" | "text" | "note"
// and `data` holds the shape of that type (see PRD §8.7).

// --- rectangles ----------------------------------------------------------------------------------

export function rectsIntersect(a, b) {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

/** The smallest rectangle containing both. Either side may be missing (null). */
export function unionRects(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export function expandRect(rect, margin) {
  return {
    minX: rect.minX - margin,
    minY: rect.minY - margin,
    maxX: rect.maxX + margin,
    maxY: rect.maxY + margin,
  };
}

export function pointInRect(point, rect) {
  return (
    point.x >= rect.minX && point.x <= rect.maxX && point.y >= rect.minY && point.y <= rect.maxY
  );
}

// --- distances -----------------------------------------------------------------------------------

/** Distance from the point (px, py) to the line segment from (ax, ay) to (bx, by). */
export function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;

  // The segment is really a single point.
  if (lengthSquared === 0) return Math.hypot(px - ax, py - ay);

  // How far along the segment the closest point is (0 = start, 1 = end), kept inside the segment.
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Distance from (px, py) to a freehand line. `points` is the flat list [x0, y0, x1, y1, ...]
 * relative to the origin (ox, oy) - the same layout strokes are stored in.
 */
export function distanceToPolyline(points, ox, oy, px, py) {
  const count = points.length / 2;
  if (count === 0) return Infinity;
  if (count === 1) return Math.hypot(px - (ox + points[0]), py - (oy + points[1]));

  let best = Infinity;
  for (let i = 0; i < count - 1; i++) {
    const distance = distanceToSegment(
      px,
      py,
      ox + points[i * 2],
      oy + points[i * 2 + 1],
      ox + points[i * 2 + 2],
      oy + points[i * 2 + 3],
    );
    if (distance < best) best = distance;
  }
  return best;
}

// --- shapes --------------------------------------------------------------------------------------

/** An arrowhead is at least 10 units long and grows with the line width. */
export const arrowHeadLength = (strokeWidth) => Math.max(10, strokeWidth * 4);
export const ARROW_HEAD_ANGLE = Math.PI / 7; // about 26 degrees either side of the line

/** A rectangle or ellipse may be stored with a negative w/h (dragged up-left); this makes them positive. */
export function normalizedBox(data) {
  return {
    x: Math.min(data.x, data.x + data.w),
    y: Math.min(data.y, data.y + data.h),
    w: Math.abs(data.w),
    h: Math.abs(data.h),
  };
}

// --- bounding boxes ------------------------------------------------------------------------------

function strokeBounds(data) {
  const points = data.points;
  if (!points || points.length < 2) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    if (points[i] < minX) minX = points[i];
    if (points[i] > maxX) maxX = points[i];
    if (points[i + 1] < minY) minY = points[i + 1];
    if (points[i + 1] > maxY) maxY = points[i + 1];
  }

  const half = data.width / 2;
  return {
    minX: data.x + minX - half,
    minY: data.y + minY - half,
    maxX: data.x + maxX + half,
    maxY: data.y + maxY + half,
  };
}

function shapeBounds(data) {
  const half = data.strokeWidth / 2;

  if (data.kind === "line" || data.kind === "arrow") {
    // An arrowhead can stick out beyond the line's end, so leave room for it.
    const extra = data.kind === "arrow" ? arrowHeadLength(data.strokeWidth) : 0;
    const x2 = data.x + data.x2;
    const y2 = data.y + data.y2;
    return {
      minX: Math.min(data.x, x2) - half - extra,
      minY: Math.min(data.y, y2) - half - extra,
      maxX: Math.max(data.x, x2) + half + extra,
      maxY: Math.max(data.y, y2) + half + extra,
    };
  }

  const box = normalizedBox(data);
  return {
    minX: box.x - half,
    minY: box.y - half,
    maxX: box.x + box.w + half,
    maxY: box.y + box.h + half,
  };
}

/**
 * The rectangle an element covers on the board (including its line width), or null if it has
 * nothing to draw. Text has no fixed size, so the caller supplies `measureText(element)`, which
 * returns { width, height } in world units.
 */
export function boundsOfElement(element, measureText) {
  const data = element.data;

  switch (element.type) {
    case "stroke":
      return strokeBounds(data);
    case "shape":
      return shapeBounds(data);
    case "note":
      return { minX: data.x, minY: data.y, maxX: data.x + data.w, maxY: data.y + data.h };
    case "text": {
      const { width, height } = measureText(element);
      return { minX: data.x, minY: data.y, maxX: data.x + width, maxY: data.y + height };
    }
    default:
      return null; // an unknown kind of element: ignore it rather than crash
  }
}

/** Drawing order: lower `z` first; elements with the same `z` are ordered by id (the same on every screen). */
export function compareElements(a, b) {
  if (a.z !== b.z) return a.z - b.z;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}
