import {
  boundsOfElement,
  compareElements,
  distanceToPolyline,
  distanceToSegment,
  normalizedBox,
  pointInRect,
} from "./geometry.js";

// "Which element is under this point?" - used by selecting, moving and erasing.
//
// All points are in world coordinates. `tolerance` is how far off a click may be and still count,
// in world units (the engine converts about 6 screen pixels, so it feels the same at every zoom).

function hitStroke(data, point, tolerance) {
  const distance = distanceToPolyline(data.points, data.x, data.y, point.x, point.y);
  return distance <= data.width / 2 + tolerance;
}

function hitRectangle(data, point, reach) {
  const box = normalizedBox(data);
  const insideOuter =
    point.x >= box.x - reach &&
    point.x <= box.x + box.w + reach &&
    point.y >= box.y - reach &&
    point.y <= box.y + box.h + reach;
  if (!insideOuter) return false;
  if (data.fill) return true; // a filled rectangle can be hit anywhere inside

  // An empty rectangle can only be hit near its outline, not in the hollow middle.
  const insideInner =
    point.x > box.x + reach &&
    point.x < box.x + box.w - reach &&
    point.y > box.y + reach &&
    point.y < box.y + box.h - reach;
  return !insideInner;
}

function hitEllipse(data, point, reach) {
  const box = normalizedBox(data);
  const rx = box.w / 2;
  const ry = box.h / 2;

  // A flat ellipse is really a line segment.
  if (rx === 0 || ry === 0) {
    return distanceToSegment(point.x, point.y, box.x, box.y, box.x + box.w, box.y + box.h) <= reach;
  }

  // `d` is 1 exactly on the outline, below 1 inside, above 1 outside. Multiplying by the smaller
  // radius turns the distance from the outline back into (approximate) world units.
  const dx = (point.x - (box.x + rx)) / rx;
  const dy = (point.y - (box.y + ry)) / ry;
  const d = Math.hypot(dx, dy);
  const unit = Math.min(rx, ry);

  return data.fill ? d <= 1 + reach / unit : Math.abs(d - 1) * unit <= reach;
}

function hitShape(data, point, tolerance) {
  const reach = data.strokeWidth / 2 + tolerance;

  switch (data.kind) {
    case "line":
    case "arrow":
      return (
        distanceToSegment(point.x, point.y, data.x, data.y, data.x + data.x2, data.y + data.y2) <=
        reach
      );
    case "ellipse":
      return hitEllipse(data, point, reach);
    default:
      return hitRectangle(data, point, reach);
  }
}

/** Is this one element under the point? `measureText(element)` sizes text elements. */
export function hitTestElement(element, point, tolerance, measureText) {
  switch (element.type) {
    case "stroke":
      return hitStroke(element.data, point, tolerance);
    case "shape":
      return hitShape(element.data, point, tolerance);
    case "note":
    case "text": {
      // Notes and text count as a plain box. Text gets the tolerance too, because its box is tight.
      const bounds = boundsOfElement(element, measureText);
      const reach = element.type === "text" ? tolerance : 0;
      return pointInRect(point, {
        minX: bounds.minX - reach,
        minY: bounds.minY - reach,
        maxX: bounds.maxX + reach,
        maxY: bounds.maxY + reach,
      });
    }
    default:
      return false;
  }
}

/** Of the candidate elements, the topmost one (drawn last) that is under the point, or null. */
export function pickTopmost(candidates, point, tolerance, measureText) {
  let top = null;
  for (const element of candidates) {
    if (top && compareElements(element, top) < 0) continue; // already below the best so far
    if (hitTestElement(element, point, tolerance, measureText)) top = element;
  }
  return top;
}
