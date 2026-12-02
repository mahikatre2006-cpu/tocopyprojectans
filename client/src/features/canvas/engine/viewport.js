import { WORLD_LIMIT, ZOOM_MAX, ZOOM_MIN } from "@boardly/shared";

// The viewport is the window onto the (endless) board.
//
//   world coordinates   where things live on the board. Every saved element uses these.
//   screen coordinates  pixels inside the canvas element (0,0 = its top-left corner).
//
// A viewport is { panX, panY, zoom }:
//   screen = world * zoom + pan        world = (screen - pan) / zoom
//
// All functions here are pure: they take a viewport and return a NEW one.
// `size` is the canvas size in CSS pixels, { width, height }.

export const createViewport = (panX = 0, panY = 0, zoom = 1) => ({ panX, panY, zoom });

export const clampZoom = (zoom) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));

export const screenToWorld = (viewport, point) => ({
  x: (point.x - viewport.panX) / viewport.zoom,
  y: (point.y - viewport.panY) / viewport.zoom,
});

export const worldToScreen = (viewport, point) => ({
  x: point.x * viewport.zoom + viewport.panX,
  y: point.y * viewport.zoom + viewport.panY,
});

/** The part of the board currently visible, as a rectangle in world coordinates. */
export function visibleWorldRect(viewport, size) {
  const topLeft = screenToWorld(viewport, { x: 0, y: 0 });
  const bottomRight = screenToWorld(viewport, { x: size.width, y: size.height });
  return { minX: topLeft.x, minY: topLeft.y, maxX: bottomRight.x, maxY: bottomRight.y };
}

/**
 * Keep the middle of the screen inside the board's limits (+-50 000 units), so nobody can scroll
 * off into empty space and get lost. Without a size there is nothing to clamp against.
 */
export function clampViewport(viewport, size) {
  if (!size) return viewport;

  const centerX = (size.width / 2 - viewport.panX) / viewport.zoom;
  const centerY = (size.height / 2 - viewport.panY) / viewport.zoom;
  const limitedX = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, centerX));
  const limitedY = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, centerY));
  if (limitedX === centerX && limitedY === centerY) return viewport;

  return {
    zoom: viewport.zoom,
    panX: size.width / 2 - limitedX * viewport.zoom,
    panY: size.height / 2 - limitedY * viewport.zoom,
  };
}

/** Slide the view by a number of screen pixels (dragging the board right = positive dx). */
export function panBy(viewport, dx, dy, size) {
  return clampViewport({ ...viewport, panX: viewport.panX + dx, panY: viewport.panY + dy }, size);
}

/**
 * Zoom by a factor (1.25 = 25 % closer) while keeping the board point under `screenPoint` exactly
 * where it is on screen - so the zoom feels anchored to the cursor, a pinch, or the screen centre.
 */
export function zoomAt(viewport, screenPoint, factor, size) {
  const zoom = clampZoom(viewport.zoom * factor);
  if (zoom === viewport.zoom) return viewport;

  const world = screenToWorld(viewport, screenPoint);
  return clampViewport(
    {
      zoom,
      panX: screenPoint.x - world.x * zoom,
      panY: screenPoint.y - world.y * zoom,
    },
    size,
  );
}

/** Zoom to an exact level (for example 100 %) around a screen point. */
export function zoomTo(viewport, zoom, screenPoint, size) {
  return zoomAt(viewport, screenPoint, clampZoom(zoom) / viewport.zoom, size);
}

/**
 * A viewport that shows a whole rectangle (in world coordinates) centred, with some padding.
 * It never zooms in past `maxZoom` (default 100 %), so a tiny drawing is not blown up.
 */
export function fitToRect(rect, size, { padding = 48, maxZoom = 1 } = {}) {
  const width = Math.max(rect.maxX - rect.minX, 1);
  const height = Math.max(rect.maxY - rect.minY, 1);
  const availableWidth = Math.max(size.width - padding * 2, 1);
  const availableHeight = Math.max(size.height - padding * 2, 1);

  const zoom = clampZoom(Math.min(availableWidth / width, availableHeight / height, maxZoom));
  const centerX = (rect.minX + rect.maxX) / 2;
  const centerY = (rect.minY + rect.maxY) / 2;

  return {
    zoom,
    panX: size.width / 2 - centerX * zoom,
    panY: size.height / 2 - centerY * zoom,
  };
}
