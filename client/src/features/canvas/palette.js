// The choices offered in the style panel. These are CONTENT colours (what people draw with), not
// interface colours, so they live here and not in the design tokens (PRD §13.5).

import { NOTE_COLORS } from "@boardly/shared";

export const INK_COLORS = Object.freeze([
  "#F1F5F9", // default
  "#13A8FF",
  "#A8EFCF",
  "#FFC4A6",
  "#FF6B6B",
  "#FFA94D",
  "#FFE066",
  "#69DB7C",
  "#748FFC",
  "#B197FC",
  "#F783AC",
  "#868E96",
]);

// Line widths: the four quick choices, plus a slider for anything in between.
export const WIDTH_PRESETS = Object.freeze([2, 4, 8, 14]);
export const FONT_SIZE_PRESETS = Object.freeze([14, 18, 24, 32, 48]);

// What the very first stroke looks like before anyone touches the style panel.
export const DEFAULT_STYLE = Object.freeze({
  color: INK_COLORS[0],
  width: 4,
  opacity: 1,
  fill: null, // shapes: null = no fill
  noteColor: NOTE_COLORS[0], // the next sticky note (notes have their own, smaller palette)
  fontSize: 24,
});
