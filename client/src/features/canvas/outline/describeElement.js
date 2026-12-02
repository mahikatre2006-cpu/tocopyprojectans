// What to call an element in words, for the outline panel and for screen-reader announcements
// ("Sticky note: "Idea"", "Rectangle", "Drawing"). PRD M13-06.

const SHAPE_NAMES = { rect: "Rectangle", ellipse: "Ellipse", line: "Line", arrow: "Arrow" };
const QUOTE_MAX = 40;

/** The first part of some text on one line, in quotes, or null when there is none. */
function quoted(text) {
  const oneLine = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!oneLine) return null;
  const characters = [...oneLine];
  const shown =
    characters.length > QUOTE_MAX ? `${characters.slice(0, QUOTE_MAX - 1).join("")}…` : oneLine;
  return `"${shown}"`;
}

export function describeElement(element) {
  const { type, data } = element;
  if (type === "note") {
    const text = quoted(data.text);
    return text ? `Sticky note: ${text}` : "Sticky note (empty)";
  }
  if (type === "text") {
    const text = quoted(data.text);
    return text ? `Text: ${text}` : "Text";
  }
  if (type === "stroke") return "Drawing";
  if (type === "shape") return SHAPE_NAMES[data.kind] ?? "Shape";
  return "Item";
}
