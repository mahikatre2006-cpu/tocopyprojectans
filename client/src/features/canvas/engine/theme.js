// What the canvas draws with. Values come from docs/DESIGN.md (section "Whiteboard canvas
// appearance", PRD §13.0.7). A canvas cannot read CSS variables cheaply on every frame, so the
// drawing colours live here, in ONE place, instead of being scattered through the renderers.

// The workspace comes in two modes, chosen per person (never stored on the board): "dark" (deep blue
// workspace) and "light" (white workspace). What is SAVED on the board never changes with the mode.
// The default ink is saved as "#F1F5F9" (the "white" of the palette); `ink()` below turns it into
// black on the white workspace, so default drawings are always readable on either background.
export const INK_TOKEN = "#F1F5F9";

const MODES = {
  dark: {
    background: "#101A5C", // the workspace: Boardly's deep ink blue (the page around it is darker)
    gridDot: "rgba(244, 247, 254, 0.14)", // the small dots of the grid
    gridLine: "rgba(244, 247, 254, 0.07)", // the faint ruled line every 5th grid step
    defaultInk: INK_TOKEN, // how the default ink looks on screen
    noteText: "#050505", // text on the pastel sticky notes
    noteShadow: "rgba(4, 8, 40, 0.55)", // the drop shadow under a sticky note
    selection: "#8FB0FF", // selection outline and handles
    eraserRing: "rgba(244, 247, 254, 0.6)", // the circle that follows the eraser
    handleFill: "#101A5C", // inside of the square resize handles
  },
  light: {
    background: "#FFFFFF",
    gridDot: "rgba(16, 26, 92, 0.18)",
    gridLine: "rgba(16, 26, 92, 0.08)",
    defaultInk: "#0B0B0C",
    noteText: "#050505",
    noteShadow: "rgba(0, 0, 0, 0.22)",
    selection: "#205CFA", // Boardly blue: stands out on white
    eraserRing: "rgba(0, 0, 0, 0.55)",
    handleFill: "#FFFFFF",
  },
};

// The values in use right now. Starts dark (what the tests and tools expect); the board page picks
// the person's saved mode when it opens (canvasMode.js).
export const CANVAS_THEME = { ...MODES.dark };

let currentMode = "dark";

/** Switch the drawing colours. The caller redraws (engine.invalidate()). */
export function setCanvasMode(mode) {
  currentMode = mode === "light" ? "light" : "dark";
  Object.assign(CANVAS_THEME, MODES[currentMode]);
}
export const getCanvasMode = () => currentMode;

/** The colour to paint a saved colour with: the default ink follows the workspace, others stay as saved. */
export const ink = (color) =>
  typeof color === "string" && color.toUpperCase() === INK_TOKEN ? CANVAS_THEME.defaultInk : color;

// The grid: a dot every 24 world units, a ruled line every 5th step.
export const GRID_SPACING = 24;
export const GRID_MAJOR_EVERY = 5;
// Below this zoom the dots are too small and too many to be useful, so only the ruled lines remain.
export const GRID_DOTS_MIN_ZOOM = 0.4;

export const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Text is laid out with this line height (a multiple of the font size).
export const LINE_HEIGHT = 1.3;

/** Same as ink(), for a given mode (the colour buttons use it so they match before the canvas redraws). */
export const inkIn = (mode, color) =>
  typeof color === "string" && color.toUpperCase() === INK_TOKEN ? MODES[mode].defaultInk : color;
