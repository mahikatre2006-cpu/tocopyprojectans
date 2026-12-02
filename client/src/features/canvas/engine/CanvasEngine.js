import { ZOOM_MAX, ZOOM_MIN } from "@boardly/shared";
import {
  boundsOfElement,
  compareElements,
  expandRect,
  rectsIntersect,
  unionRects,
} from "./geometry.js";
import { hitTestElement, pickTopmost } from "./hitTest.js";
import { drawElement, drawGrid } from "./renderers.js";
import { SpatialIndex } from "./spatialIndex.js";
import { TextLayout } from "./textLayout.js";
import { CANVAS_THEME } from "./theme.js";
import {
  createViewport,
  fitToRect,
  panBy,
  screenToWorld,
  visibleWorldRect,
  worldToScreen,
  zoomAt,
  zoomTo,
} from "./viewport.js";

/** How far (in screen pixels) a click may miss an element and still count as hitting it. */
const HIT_TOLERANCE_PX = 6;
/** Elements smaller than this on screen (in pixels) are not worth drawing. */
const MIN_VISIBLE_PX = 0.5;
/** How faded an element looks while the eraser is about to delete it. */
const DIMMED_ALPHA = 0.3;
/** The most the canvas backing store is scaled for sharp screens (more costs speed, adds little). */
const MAX_DPR = 2;

/**
 * The drawing surface of the whiteboard. It knows nothing about React, the network or tools.
 *
 * It owns two canvases stacked on top of each other:
 *   - the STATIC canvas: the grid and every committed element. Redrawn only when something changed.
 *   - the OVERLAY canvas: temporary things on top (the line being drawn right now, the selection).
 *     Whoever needs it plugs in a painter with setOverlayPainter().
 *
 * Elements are { id, type, z, data } in WORLD coordinates. The engine turns them into pixels using
 * the viewport (pan and zoom). Nothing is ever drawn directly: changes only mark the canvas
 * "dirty" and ask for a frame; the actual drawing happens at most once per animation frame.
 *
 * Events (engine.on(name, fn)):
 *   "viewport"  the pan or zoom changed        -> fn(viewport)
 *   "pointer"   something happened with the pointer (see input.js) -> fn({ phase, world, ... })
 */
export class CanvasEngine {
  /**
   * @param {object} options
   *   staticCanvas, overlayCanvas  the two <canvas> elements (or look-alikes in tests)
   *   raf / caf                    requestAnimationFrame / cancelAnimationFrame (replaceable in tests)
   */
  constructor({
    staticCanvas,
    overlayCanvas,
    raf = (callback) => requestAnimationFrame(callback),
    caf = (handle) => cancelAnimationFrame(handle),
  }) {
    this.staticCanvas = staticCanvas;
    this.overlayCanvas = overlayCanvas;
    this.staticCtx = staticCanvas.getContext("2d");
    this.overlayCtx = overlayCanvas.getContext("2d");
    this.raf = raf;
    this.caf = caf;

    this.elements = new Map(); // id -> element
    this.bounds = new Map(); // id -> bounding rectangle
    this.index = new SpatialIndex();
    this.layout = new TextLayout(this.staticCtx);

    this.viewport = createViewport();
    this.size = { width: 0, height: 0 }; // canvas size in CSS pixels
    this.dpr = 1;
    this.placedOrigin = false; // has the view been centred yet?

    this.staticDirty = true;
    this.overlayDirty = true;
    this.frameHandle = null;
    this.destroyed = false;

    this.hidden = new Set(); // ids not drawn (an element whose text is being edited)
    this.dimmed = new Set(); // ids drawn faded (what the eraser is about to delete)

    this.overlayPainter = null;
    this.panMode = false; // true while the Hand tool (or Space) is active
    this.listeners = new Map();

    // Numbers for the performance lab.
    this.stats = { lastRenderMs: 0, lastDrawnCount: 0, framesRendered: 0 };

    // Measuring text sizes is how text elements learn their bounding box.
    this.measureText = (element) => {
      const { text, fontSize, w } = element.data;
      const { width, height } = this.layout.layout(fontSize, text, w ?? null);
      return { width, height };
    };
  }

  // --- events -------------------------------------------------------------------------------------

  /** Listen to an event. Returns a function that stops listening. */
  on(event, listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(listener);
    return () => this.listeners.get(event)?.delete(listener);
  }

  emit(event, payload) {
    this.listeners.get(event)?.forEach((listener) => listener(payload));
  }

  // --- size ---------------------------------------------------------------------------------------

  /**
   * Tell the engine how big the canvas is (CSS pixels) and how sharp the screen is. The canvases'
   * real pixel size becomes size x dpr, so lines stay crisp on high-resolution screens.
   */
  resize(width, height, devicePixelRatio = 1) {
    this.dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
    this.size = { width, height };

    for (const canvas of [this.staticCanvas, this.overlayCanvas]) {
      canvas.width = Math.max(1, Math.round(width * this.dpr));
      canvas.height = Math.max(1, Math.round(height * this.dpr));
    }

    // The first time we know the size, put the board's origin in the middle of the screen.
    if (!this.placedOrigin && width > 0 && height > 0) {
      this.placedOrigin = true;
      this.viewport = createViewport(width / 2, height / 2, 1);
      this.emit("viewport", this.viewport);
    }
    this.invalidate();
  }

  // --- elements -----------------------------------------------------------------------------------

  /** Replace everything on the board. */
  setElements(list) {
    this.elements.clear();
    this.bounds.clear();
    this.index.clear();
    for (const element of list) this.addToStore(element);
    this.invalidate();
  }

  /** Add an element, or replace the one with the same id (use this for every change). */
  upsert(element) {
    this.addToStore(element);
    this.invalidate();
  }

  remove(id) {
    if (!this.elements.delete(id)) return;
    this.bounds.delete(id);
    this.index.remove(id);
    this.invalidate();
  }

  getElement(id) {
    return this.elements.get(id) ?? null;
  }

  /** All elements in drawing order (bottom first). */
  getElements() {
    return [...this.elements.values()].sort(compareElements);
  }

  addToStore(element) {
    const bounds = boundsOfElement(element, this.measureText);
    if (!bounds) {
      // Nothing to draw (for example a stroke with no points): make sure no old copy lingers.
      this.elements.delete(element.id);
      this.bounds.delete(element.id);
      this.index.remove(element.id);
      return;
    }
    this.elements.set(element.id, element);
    this.bounds.set(element.id, bounds);
    this.index.insert(element.id, bounds);
  }

  // --- viewport -----------------------------------------------------------------------------------

  getViewport() {
    return this.viewport;
  }

  setViewport(viewport) {
    this.viewport = viewport;
    this.emit("viewport", viewport);
    this.invalidate();
  }

  screenToWorld(point) {
    return screenToWorld(this.viewport, point);
  }

  worldToScreen(point) {
    return worldToScreen(this.viewport, point);
  }

  /** Slide the view by screen pixels. */
  panBy(dx, dy) {
    this.setViewport(panBy(this.viewport, dx, dy, this.size));
  }

  /** Zoom by a factor, anchored at a screen point (the cursor or the middle of a pinch). */
  zoomAt(screenPoint, factor) {
    const next = zoomAt(this.viewport, screenPoint, factor, this.size);
    if (next !== this.viewport) this.setViewport(next);
  }

  /** Zoom in (factor > 1) or out around the middle of the screen - what the +/- buttons do. */
  zoomBy(factor) {
    this.zoomAt({ x: this.size.width / 2, y: this.size.height / 2 }, factor);
  }

  /** Jump to an exact zoom level (1 = 100 %) around the middle of the screen. */
  setZoom(zoom) {
    const center = { x: this.size.width / 2, y: this.size.height / 2 };
    const next = zoomTo(this.viewport, zoom, center, this.size);
    if (next !== this.viewport) this.setViewport(next);
  }

  /**
   * Make sure an element is on screen: if it is not fully visible, slide the view so that it is in
   * the middle (the zoom stays). Used when the keyboard or the outline selects something far away.
   */
  reveal(id) {
    const bounds = this.bounds.get(id);
    if (!bounds) return;
    const margin = 24;
    const topLeft = this.worldToScreen({ x: bounds.minX, y: bounds.minY });
    const bottomRight = this.worldToScreen({ x: bounds.maxX, y: bounds.maxY });
    const { width, height } = this.size;
    const visible =
      topLeft.x >= margin &&
      topLeft.y >= margin &&
      bottomRight.x <= width - margin &&
      bottomRight.y <= height - margin;
    if (visible) return;

    const centre = this.worldToScreen({
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    });
    this.panBy(width / 2 - centre.x, height / 2 - centre.y);
  }

  /** The world point in the middle of the screen (where keyboard users create things). */
  viewCentre() {
    return this.screenToWorld({ x: this.size.width / 2, y: this.size.height / 2 });
  }

  /** Show everything on the board; with an empty board, go back to the origin at 100 %. */
  fitContent() {
    const content = this.exportBounds();
    if (!content) {
      this.setViewport(createViewport(this.size.width / 2, this.size.height / 2, 1));
      return;
    }
    this.setViewport(fitToRect(content, this.size));
  }

  get minZoom() {
    return ZOOM_MIN;
  }

  get maxZoom() {
    return ZOOM_MAX;
  }

  // --- questions about the board ------------------------------------------------------------------

  /** Elements touching a rectangle (world units), in drawing order. */
  queryRect(rect) {
    const found = [];
    for (const id of this.index.query(rect)) {
      if (rectsIntersect(this.bounds.get(id), rect)) found.push(this.elements.get(id));
    }
    return found.sort(compareElements);
  }

  /**
   * The topmost element at a point (world units), or null. A click may miss by about 6 screen
   * pixels; that is converted to world units here so it feels the same at every zoom.
   */
  hitTest(worldPoint, { tolerancePx = HIT_TOLERANCE_PX } = {}) {
    const tolerance = tolerancePx / this.viewport.zoom;
    const area = {
      minX: worldPoint.x - tolerance,
      minY: worldPoint.y - tolerance,
      maxX: worldPoint.x + tolerance,
      maxY: worldPoint.y + tolerance,
    };

    const candidates = [];
    for (const id of this.index.query(area)) candidates.push(this.elements.get(id));
    return pickTopmost(candidates, worldPoint, tolerance, this.measureText);
  }

  /** Every element at a point (not just the topmost). `tolerancePx` is the reach in screen pixels. */
  hitTestAll(worldPoint, { tolerancePx = HIT_TOLERANCE_PX } = {}) {
    const tolerance = tolerancePx / this.viewport.zoom;
    const area = {
      minX: worldPoint.x - tolerance,
      minY: worldPoint.y - tolerance,
      maxX: worldPoint.x + tolerance,
      maxY: worldPoint.y + tolerance,
    };

    const found = [];
    for (const id of this.index.query(area)) {
      const element = this.elements.get(id);
      if (hitTestElement(element, worldPoint, tolerance, this.measureText)) found.push(element);
    }
    return found;
  }

  /** The rectangle that holds every element (world units), or null on an empty board. */
  exportBounds() {
    let union = null;
    for (const bounds of this.bounds.values()) union = unionRects(union, bounds);
    return union;
  }

  // --- temporary looks ----------------------------------------------------------------------------

  /** Stop drawing these elements for now (pass [] to show them again). */
  setHidden(ids) {
    this.hidden = new Set(ids);
    this.invalidate();
  }

  /** Draw these elements faded (pass [] to restore them). */
  setDimmed(ids) {
    this.dimmed = new Set(ids);
    this.invalidate();
  }

  // --- overlay and modes --------------------------------------------------------------------------

  /**
   * Plug in whatever should be drawn on the overlay canvas. It is called as
   * painter(ctx, { viewport, dpr }) with the context already in world coordinates, every time the
   * overlay is redrawn. Pass null to remove it. Call invalidateOverlay() whenever it should redraw.
   */
  setOverlayPainter(painter) {
    this.overlayPainter = painter;
    this.invalidateOverlay();
  }

  /** The Hand tool: while on, dragging pans the board instead of reaching the tools. */
  setPanMode(on) {
    this.panMode = Boolean(on);
    this.updateCursor();
  }

  /** The mouse cursor over the canvas. */
  setCursor(cursor) {
    this.cursorOverride = cursor;
    this.updateCursor();
  }

  updateCursor() {
    this.overlayCanvas.style.cursor = this.panMode ? "grab" : (this.cursorOverride ?? "default");
  }

  // --- drawing ------------------------------------------------------------------------------------

  /** Ask for the elements/grid to be redrawn on the next frame. */
  invalidate() {
    this.staticDirty = true;
    this.overlayDirty = true;
    this.requestFrame();
  }

  /** Ask for just the overlay to be redrawn on the next frame. */
  invalidateOverlay() {
    this.overlayDirty = true;
    this.requestFrame();
  }

  requestFrame() {
    if (this.frameHandle !== null || this.destroyed) return;
    this.frameHandle = this.raf(() => {
      this.frameHandle = null;
      this.render();
    });
  }

  /** Redraw whatever is dirty, right now. Normally called once per frame by the engine itself. */
  render() {
    if (this.destroyed) return;
    const started = performance.now();

    if (this.staticDirty) this.renderStatic();
    if (this.overlayDirty) this.renderOverlay();

    this.stats.lastRenderMs = performance.now() - started;
    this.stats.framesRendered += 1;
  }

  /** Put a context into world coordinates: after this, drawing at (x, y) means board position (x, y). */
  applyWorldTransform(ctx) {
    const { zoom, panX, panY } = this.viewport;
    const scale = this.dpr;
    ctx.setTransform(scale * zoom, 0, 0, scale * zoom, scale * panX, scale * panY);
  }

  renderStatic() {
    this.staticDirty = false;
    const ctx = this.staticCtx;

    // Background first, in plain pixels.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = CANVAS_THEME.background;
    ctx.fillRect(0, 0, this.staticCanvas.width, this.staticCanvas.height);

    this.applyWorldTransform(ctx);
    const visible = visibleWorldRect(this.viewport, this.size);
    drawGrid(ctx, this.viewport, visible);

    // Only elements that touch the visible area are looked at - the spatial index finds them.
    const margin = 8 / this.viewport.zoom; // a little extra so thick line ends are not cut off
    const area = expandRect(visible, margin);
    const toDraw = [];
    for (const id of this.index.query(area)) {
      const bounds = this.bounds.get(id);
      if (this.hidden.has(id) || !rectsIntersect(bounds, area)) continue;

      // Skip anything too small to see at this zoom.
      const onScreen =
        Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * this.viewport.zoom;
      if (onScreen < MIN_VISIBLE_PX) continue;
      toDraw.push(this.elements.get(id));
    }
    toDraw.sort(compareElements);

    const view = { zoom: this.viewport.zoom, layout: this.layout, alpha: 1 };
    for (const element of toDraw) {
      view.alpha = this.dimmed.has(element.id) ? DIMMED_ALPHA : 1;
      drawElement(ctx, element, view);
    }
    ctx.globalAlpha = 1;

    this.stats.lastDrawnCount = toDraw.length;
  }

  renderOverlay() {
    this.overlayDirty = false;
    const ctx = this.overlayCtx;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);

    if (!this.overlayPainter) return;
    this.applyWorldTransform(ctx);
    this.overlayPainter(ctx, { viewport: this.viewport, dpr: this.dpr });
  }

  /** Stop drawing for good (when the board page closes). */
  destroy() {
    this.destroyed = true;
    if (this.frameHandle !== null) this.caf(this.frameHandle);
    this.frameHandle = null;
    this.listeners.clear();
  }
}
