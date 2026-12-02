import { describe, expect, it } from "vitest";
import {
  TextLayout,
  truncateLines,
  wrapText,
} from "../../src/features/canvas/engine/textLayout.js";

// A pretend font where every character is exactly 10 units wide.
const measure = (text) => text.length * 10;

describe("wrapText", () => {
  it("keeps short text on one line", () => {
    expect(wrapText(measure, "hello world", 200)).toEqual(["hello world"]);
  });

  it("wraps at word boundaries", () => {
    // 100 units = 10 characters per line
    expect(wrapText(measure, "one two three four", 100)).toEqual(["one two", "three four"]);
  });

  it("always starts a new line at an explicit line break", () => {
    expect(wrapText(measure, "first\nsecond", 500)).toEqual(["first", "second"]);
    expect(wrapText(measure, "a\n\nb", 500)).toEqual(["a", "", "b"]); // blank line kept
  });

  it("breaks a word that is too long for any line", () => {
    expect(wrapText(measure, "abcdefghijklmno", 100)).toEqual(["abcdefghij", "klmno"]);
  });

  it("starts a fresh line for the next word after a long word", () => {
    expect(wrapText(measure, "supercalifragilistic ok", 100)).toEqual([
      "supercalif",
      "ragilistic",
      "ok",
    ]);
  });

  it("with no width limit only splits at line breaks", () => {
    expect(wrapText(measure, "a very long line that never wraps\nsecond", null)).toEqual([
      "a very long line that never wraps",
      "second",
    ]);
  });

  it("handles empty text", () => {
    expect(wrapText(measure, "", 100)).toEqual([""]);
  });

  it("counts an emoji as one letter (not two) when breaking a long word", () => {
    const perLetter = (text) => [...text].length * 10; // measure by characters, not UTF-16 units
    expect(wrapText(perLetter, "😀😀😀😀😀😀", 30)).toEqual(["😀😀😀", "😀😀😀"]);
  });
});

describe("truncateLines", () => {
  const lines = ["one", "two", "three", "four"];

  it("leaves text alone when it fits", () => {
    expect(truncateLines(measure, lines, 4, 100)).toBe(lines);
    expect(truncateLines(measure, lines, 10, 100)).toBe(lines);
  });

  it("cuts to the allowed lines and marks the cut with an ellipsis", () => {
    expect(truncateLines(measure, lines, 2, 100)).toEqual(["one", "two…"]);
  });

  it("shortens the last kept line so the ellipsis still fits", () => {
    // "abcdefghij" is 100 wide; adding "…" would be 110 > 100, so a letter goes.
    expect(truncateLines(measure, ["short", "abcdefghij", "more"], 2, 100)).toEqual([
      "short",
      "abcdefghi…",
    ]);
  });

  it("returns nothing when no line fits", () => {
    expect(truncateLines(measure, lines, 0, 100)).toEqual([]);
  });
});

describe("TextLayout", () => {
  /** A fake canvas context that counts how often text is measured. */
  function fakeContext() {
    const context = {
      font: "",
      measured: 0,
      measureText(text) {
        context.measured += 1;
        return { width: text.length * 10 };
      },
    };
    return context;
  }

  it("lays out text: lines, size and line height", () => {
    const layout = new TextLayout(fakeContext()).layout(20, "one two three four", 100);

    expect(layout.lines).toEqual(["one two", "three four"]);
    expect(layout.lineHeight).toBeCloseTo(26); // 20 * 1.3
    expect(layout.height).toBeCloseTo(52);
    expect(layout.width).toBe(100); // wrapped text is as wide as the wrap width
  });

  it("without a wrap width, the width is that of the widest line", () => {
    const layout = new TextLayout(fakeContext()).layout(16, "ab\nabcd", null);
    expect(layout.width).toBe(40);
  });

  it("sets the font for the requested size", () => {
    const context = fakeContext();
    new TextLayout(context).layout(24, "hi", null);
    expect(context.font).toMatch(/^24px /);
  });

  it("remembers answers: the same text is not measured again", () => {
    const context = fakeContext();
    const layout = new TextLayout(context);

    const first = layout.layout(20, "hello there world", 100);
    const measuredAfterFirst = context.measured;
    const second = layout.layout(20, "hello there world", 100);

    expect(second).toBe(first);
    expect(context.measured).toBe(measuredAfterFirst);
  });

  it("treats a different size or wrap width as different text", () => {
    const layout = new TextLayout(fakeContext());
    expect(layout.layout(20, "hello world", 60)).not.toBe(layout.layout(20, "hello world", 200));
    expect(layout.layout(20, "hello world", 60)).not.toBe(layout.layout(30, "hello world", 60));
  });
});
