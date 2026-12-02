import { FONT_FAMILY, LINE_HEIGHT } from "./theme.js";

// Text on a canvas has no layout of its own: we must cut it into lines ourselves.
//
// `measure(text)` is a function that returns how wide a piece of text is (in the current font).
// Passing it in (instead of using the canvas directly) keeps these functions easy to test.

/**
 * Cut `text` into lines that fit in `maxWidth`.
 *   - an explicit line break ("\n") always starts a new line
 *   - words are kept whole where possible
 *   - a single word wider than the whole line is broken between letters
 * With `maxWidth` of null the text is only split at explicit line breaks.
 */
export function wrapText(measure, text, maxWidth) {
  const lines = [];

  for (const paragraph of text.split("\n")) {
    if (maxWidth == null) {
      lines.push(paragraph);
      continue;
    }

    let current = "";
    for (const word of paragraph.split(" ")) {
      const candidate = current === "" ? word : `${current} ${word}`;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }

      if (current !== "") lines.push(current); // the line is full: start a new one with this word
      current = "";

      // A word that is too wide for a line of its own is broken between letters.
      let piece = "";
      for (const letter of word) {
        if (piece !== "" && measure(piece + letter) > maxWidth) {
          lines.push(piece);
          piece = "";
        }
        piece += letter;
      }
      current = piece;
    }
    lines.push(current);
  }

  return lines;
}

/**
 * Keep only the first `maxLines` lines. If lines were dropped, the last one ends with "…"
 * (shortened until it still fits), so the reader can tell the text continues.
 */
export function truncateLines(measure, lines, maxLines, maxWidth) {
  if (lines.length <= maxLines) return lines;
  if (maxLines <= 0) return [];

  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 0 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

const CACHE_LIMIT = 3000;

/**
 * Measures and lays out text using a canvas 2D context, and remembers the answers: laying out the
 * same text again (every redraw while panning) costs a lookup instead of a measurement.
 */
export class TextLayout {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
  }

  /** Set the context's font for a size and return a function that measures text in it. */
  measurer(fontSize) {
    this.ctx.font = `${fontSize}px ${FONT_FAMILY}`;
    return (text) => this.ctx.measureText(text).width;
  }

  /**
   * Lay out text: { lines, width, height, lineHeight } in world units.
   * `maxWidth` is the width to wrap to, or null for "only at line breaks".
   */
  layout(fontSize, text, maxWidth = null) {
    const key = `${fontSize}|${maxWidth}|${text}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const measure = this.measurer(fontSize);
    const lines = wrapText(measure, text, maxWidth);
    const lineHeight = fontSize * LINE_HEIGHT;
    const widest = lines.reduce((widest, line) => Math.max(widest, measure(line)), 0);

    const result = {
      lines,
      width: maxWidth ?? widest,
      height: lines.length * lineHeight,
      lineHeight,
    };

    if (this.cache.size >= CACHE_LIMIT) this.cache.clear(); // simple way to keep memory bounded
    this.cache.set(key, result);
    return result;
  }
}
