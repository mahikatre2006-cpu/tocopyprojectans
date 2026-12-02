import { ARROW_HEAD_ANGLE, arrowHeadLength, normalizedBox } from "./geometry.js";
import { truncateLines } from "./textLayout.js";
import {
  CANVAS_THEME,
  FONT_FAMILY,
  GRID_DOTS_MIN_ZOOM,
  GRID_MAJOR_EVERY,
  GRID_SPACING,
  ink,
} from "./theme.js";

// One small function per kind of element. Each draws ONE element onto a canvas 2D context that is
// already set up in WORLD coordinates (the engine applies pan and zoom), so every number below is
// a world unit.
//
// `view` is { zoom, layout, alpha }: the current zoom (to keep lines at least one pixel wide and to
// skip detail nobody can see), the TextLayout used to wrap text, and an optional `alpha` (1 = normal,
// less = faded, used to dim what the eraser is about to delete).

const alphaOf = (view) => view.alpha ?? 1;

/** A line is never drawn thinner than one screen pixel, however far the user zooms out. */
const lineWidthFor = (width, zoom) => Math.max(width, 1 / zoom);

// --- freehand strokes ----------------------------------------------------------------------------

export function drawStroke(ctx, data, view) {
  const points = data.points;
  const count = points.length / 2;
  if (count === 0) return;

  const lineWidth = lineWidthFor(data.width, view.zoom);
  ctx.globalAlpha = (data.opacity ?? 1) * alphaOf(view);

  // A single tap leaves a dot.
  if (count === 1) {
    ctx.fillStyle = ink(data.color);
    ctx.beginPath();
    ctx.arc(data.x + points[0], data.y + points[1], lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.strokeStyle = ink(data.color);
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Points closer together than about 3/4 of a screen pixel make no visible difference, so skip
  // them: far fewer segments to draw when zoomed out.
  const minStep = 0.75 / view.zoom;

  ctx.beginPath();
  let lastX = data.x + points[0];
  let lastY = data.y + points[1];
  ctx.moveTo(lastX, lastY);

  // Smooth curve: each real point becomes a "control point" and the curve passes through the
  // middle between neighbouring points, which rounds off corners without needing any maths library.
  for (let i = 1; i < count - 1; i++) {
    const x = data.x + points[i * 2];
    const y = data.y + points[i * 2 + 1];
    if (Math.abs(x - lastX) < minStep && Math.abs(y - lastY) < minStep) continue;

    const nextX = data.x + points[i * 2 + 2];
    const nextY = data.y + points[i * 2 + 3];
    ctx.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
    lastX = x;
    lastY = y;
  }
  ctx.lineTo(data.x + points[(count - 1) * 2], data.y + points[(count - 1) * 2 + 1]);
  ctx.stroke();
}

// --- shapes --------------------------------------------------------------------------------------

function drawArrowHead(ctx, data, view) {
  const startX = data.x;
  const startY = data.y;
  const endX = data.x + data.x2;
  const endY = data.y + data.y2;
  const length = arrowHeadLength(lineWidthFor(data.strokeWidth, view.zoom));
  const angle = Math.atan2(endY - startY, endX - startX);

  ctx.beginPath();
  ctx.moveTo(
    endX - length * Math.cos(angle - ARROW_HEAD_ANGLE),
    endY - length * Math.sin(angle - ARROW_HEAD_ANGLE),
  );
  ctx.lineTo(endX, endY);
  ctx.lineTo(
    endX - length * Math.cos(angle + ARROW_HEAD_ANGLE),
    endY - length * Math.sin(angle + ARROW_HEAD_ANGLE),
  );
  ctx.stroke();
}

export function drawShape(ctx, data, view) {
  ctx.globalAlpha = alphaOf(view);
  ctx.strokeStyle = ink(data.stroke);
  ctx.lineWidth = lineWidthFor(data.strokeWidth, view.zoom);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (data.kind === "line" || data.kind === "arrow") {
    ctx.beginPath();
    ctx.moveTo(data.x, data.y);
    ctx.lineTo(data.x + data.x2, data.y + data.y2);
    ctx.stroke();
    if (data.kind === "arrow") drawArrowHead(ctx, data, view);
    return;
  }

  const box = normalizedBox(data);

  if (data.kind === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, box.h / 2, 0, 0, Math.PI * 2);
    if (data.fill) {
      ctx.fillStyle = ink(data.fill);
      ctx.fill();
    }
    ctx.stroke();
    return;
  }

  // rectangle
  if (data.fill) {
    ctx.fillStyle = ink(data.fill);
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  ctx.strokeRect(box.x, box.y, box.w, box.h);
}

// --- text ----------------------------------------------------------------------------------------

/** Text smaller than this on screen (in pixels) is an unreadable smudge, so it is not drawn. */
const MIN_READABLE_PX = 3;

function drawLines(ctx, lines, x, y, lineHeight) {
  for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], x, y + i * lineHeight);
}

export function drawText(ctx, data, view) {
  if (data.fontSize * view.zoom < MIN_READABLE_PX) return;

  const layout = view.layout.layout(data.fontSize, data.text, data.w ?? null);
  ctx.globalAlpha = alphaOf(view);
  ctx.font = `${data.fontSize}px ${FONT_FAMILY}`;
  ctx.fillStyle = ink(data.color);
  ctx.textBaseline = "top";
  drawLines(ctx, layout.lines, data.x, data.y, layout.lineHeight);
}

// --- sticky notes --------------------------------------------------------------------------------

export const NOTE_PADDING = 12;
const NOTE_SHADOW_OFFSET = 4;

export function drawNote(ctx, data, view) {
  ctx.globalAlpha = alphaOf(view);

  // A cheap drop shadow: the same rectangle, dark, shifted down a little. (A real canvas shadow
  // blur is slow, and almost invisible on the black workspace anyway.)
  ctx.fillStyle = CANVAS_THEME.noteShadow;
  ctx.fillRect(data.x, data.y + NOTE_SHADOW_OFFSET, data.w, data.h);

  ctx.fillStyle = data.color;
  ctx.fillRect(data.x, data.y, data.w, data.h);

  if (data.fontSize * view.zoom < MIN_READABLE_PX || !data.text) return;

  // Wrap the text to the note, and show only as many lines as fit (ending in "…" if cut off).
  const innerWidth = data.w - NOTE_PADDING * 2;
  const layout = view.layout.layout(data.fontSize, data.text, innerWidth);
  const maxLines = Math.floor((data.h - NOTE_PADDING * 2) / layout.lineHeight);
  const measure = view.layout.measurer(data.fontSize);
  const lines = truncateLines(measure, layout.lines, maxLines, innerWidth);

  ctx.font = `${data.fontSize}px ${FONT_FAMILY}`;
  ctx.fillStyle = CANVAS_THEME.noteText;
  ctx.textBaseline = "top";
  drawLines(ctx, lines, data.x + NOTE_PADDING, data.y + NOTE_PADDING, layout.lineHeight);
}

// --- any element ---------------------------------------------------------------------------------

/** Draw one element of any kind. Unknown kinds are ignored. */
export function drawElement(ctx, element, view) {
  switch (element.type) {
    case "stroke":
      return drawStroke(ctx, element.data, view);
    case "shape":
      return drawShape(ctx, element.data, view);
    case "text":
      return drawText(ctx, element.data, view);
    case "note":
      return drawNote(ctx, element.data, view);
    default:
      return undefined;
  }
}

// --- the grid ------------------------------------------------------------------------------------

/**
 * The workspace grid: a small dot every 24 units and a faint ruled line every 5th step. It is drawn
 * only for the part of the board that is visible. `visible` is that part, in world units.
 */
export function drawGrid(ctx, viewport, visible) {
  const { zoom } = viewport;
  const major = GRID_SPACING * GRID_MAJOR_EVERY;
  const pixel = 1 / zoom; // one screen pixel, in world units

  // Ruled lines every 5th step. (Skipped when they would be closer than 8 pixels apart.)
  if (major * zoom >= 8) {
    ctx.fillStyle = CANVAS_THEME.gridLine;
    const firstX = Math.floor(visible.minX / major) * major;
    const firstY = Math.floor(visible.minY / major) * major;
    for (let x = firstX; x <= visible.maxX; x += major) {
      ctx.fillRect(x, visible.minY, pixel, visible.maxY - visible.minY);
    }
    for (let y = firstY; y <= visible.maxY; y += major) {
      ctx.fillRect(visible.minX, y, visible.maxX - visible.minX, pixel);
    }
  }

  // Dots, but only when zoomed in enough for them to be useful.
  if (zoom >= GRID_DOTS_MIN_ZOOM) {
    ctx.fillStyle = CANVAS_THEME.gridDot;
    const firstX = Math.floor(visible.minX / GRID_SPACING) * GRID_SPACING;
    const firstY = Math.floor(visible.minY / GRID_SPACING) * GRID_SPACING;

    // There can be thousands of dots. Adding them all to ONE path and filling it once is much
    // faster than thousands of separate fillRect calls.
    ctx.beginPath();
    for (let x = firstX; x <= visible.maxX; x += GRID_SPACING) {
      for (let y = firstY; y <= visible.maxY; y += GRID_SPACING) {
        ctx.rect(x, y, pixel, pixel);
      }
    }
    ctx.fill();
  }
}
