import { drawElement } from "../engine/renderers.js";
import { compareElements } from "../engine/geometry.js";
import { CANVAS_THEME } from "../engine/theme.js";

// Export the board as a PNG image (PRD M12).
//
// The picture is drawn with the SAME renderer functions as the screen, onto a hidden canvas, so it
// looks like the board. Only elements are drawn: no cursors, selection handles or ghost strokes,
// because those are painted by other layers that this code never touches.

export const EXPORT_PADDING = 32; // world units of empty space around the content
export const EXPORT_MAX_SCALE = 2; // sharper than the screen, but no more
export const EXPORT_MAX_SIDE = 8_192; // longest side in pixels
// Browsers refuse canvases that are too big. Safari's limit is about 16.7 million pixels in total,
// the strictest of the major ones, so everybody gets that limit.
export const EXPORT_MAX_PIXELS = 16_777_216;
export const EMPTY_BOARD_SIZE = Object.freeze({ width: 1_200, height: 800 });

/**
 * Work out what to draw. `bounds` is the rectangle around all elements ({ minX, minY, maxX, maxY })
 * or null for an empty board. Returns
 *   { empty, x, y, width, height }   the part of the board to draw, in world units
 *   { scale, pixelWidth, pixelHeight } how big the image is
 * A huge board is drawn smaller rather than failing: the scale drops until the image fits the limits.
 */
export function planExport(bounds, { padding = EXPORT_PADDING } = {}) {
  const empty = !bounds;
  const width = empty ? EMPTY_BOARD_SIZE.width : bounds.maxX - bounds.minX + padding * 2;
  const height = empty ? EMPTY_BOARD_SIZE.height : bounds.maxY - bounds.minY + padding * 2;
  const x = empty ? -width / 2 : bounds.minX - padding;
  const y = empty ? -height / 2 : bounds.minY - padding;

  let scale = empty ? 1 : EXPORT_MAX_SCALE;
  scale = Math.min(scale, EXPORT_MAX_SIDE / Math.max(width, height));
  scale = Math.min(scale, Math.sqrt(EXPORT_MAX_PIXELS / (width * height)));

  // Round down so the image never exceeds a limit because of rounding.
  const pixelWidth = Math.max(1, Math.floor(width * scale));
  const pixelHeight = Math.max(1, Math.floor(height * scale));
  return { empty, x, y, width, height, scale, pixelWidth, pixelHeight };
}

/**
 * Draw the elements onto a 2D context set up for `plan`.
 * `background` is a colour, or null for a transparent image. `draw` is replaceable for tests.
 */
export function renderExport({ ctx, elements, plan, background, layout, draw = drawElement }) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, plan.pixelWidth, plan.pixelHeight);
  } else {
    ctx.clearRect(0, 0, plan.pixelWidth, plan.pixelHeight);
  }

  // World units -> pixels: scale, then shift so the top-left of the plan is the corner.
  ctx.setTransform(plan.scale, 0, 0, plan.scale, -plan.x * plan.scale, -plan.y * plan.scale);

  const view = { zoom: plan.scale, layout, alpha: 1 };
  for (const element of [...elements].sort(compareElements)) draw(ctx, element, view);
  ctx.globalAlpha = 1;
}

/** "boardly-sprint-planning-20261009-1342.png" */
export function exportFilename(boardName, date = new Date()) {
  const slug =
    String(boardName ?? "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "") // accents: "café" -> "cafe"
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/g, "") || "board";
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `boardly-${slug}-${stamp}.png`;
}

/** Turn a canvas into a PNG blob. Rejects when the browser cannot make one. */
function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("No image was produced."))),
      "image/png",
    );
  });
}

/** Hand a blob to the browser as a download, then let go of it. */
export function downloadBlob(
  blob,
  filename,
  { doc = document, urls = URL, wait = setTimeout } = {},
) {
  const url = urls.createObjectURL(blob);
  const link = doc.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  doc.body.appendChild(link);
  link.click();
  link.remove();
  wait(() => urls.revokeObjectURL(url), 10_000); // after the browser has started the download
}

/**
 * Export the board. Returns { filename, empty, pixelWidth, pixelHeight, scaledDown }.
 *   elements, bounds   what to draw (the engine's getElements() and exportBounds())
 *   layout             the engine's TextLayout (so text wraps exactly as on screen)
 *   boardName          for the file name
 *   transparent        no background colour
 * The environment (canvas factory, fonts, download, clock) can be replaced for tests.
 */
export async function exportBoardPng({
  elements,
  bounds,
  layout,
  boardName,
  transparent = false,
  createCanvas = () => document.createElement("canvas"),
  fontsReady = () => document.fonts?.ready,
  download = downloadBlob,
  now = () => new Date(),
}) {
  await fontsReady?.(); // text must be measured and drawn with the font the screen uses (M12-06)

  const plan = planExport(bounds);
  const canvas = createCanvas();
  canvas.width = plan.pixelWidth;
  canvas.height = plan.pixelHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The browser could not create an image.");

  renderExport({
    ctx,
    elements,
    plan,
    background: transparent ? null : CANVAS_THEME.background,
    layout,
  });

  const blob = await canvasToBlob(canvas);
  const filename = exportFilename(boardName, now());
  download(blob, filename);

  const wanted = plan.empty ? 1 : EXPORT_MAX_SCALE;
  return {
    filename,
    empty: plan.empty,
    pixelWidth: plan.pixelWidth,
    pixelHeight: plan.pixelHeight,
    scaledDown: plan.scale < wanted,
  };
}
