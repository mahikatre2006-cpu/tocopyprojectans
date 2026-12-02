// The style panel edits "colour", "width", "fill", ... but each kind of element stores them under
// its own names (a stroke has `color`, a shape has `stroke`). This file is the one place that
// knows the translation, in both directions.

const NO_FIELDS = {
  color: false,
  noteColor: false,
  width: false,
  opacity: false,
  fill: false,
  fontSize: false,
};

/**
 * Which controls the style panel shows for a kind: "pen", "rect", "ellipse", "line", "arrow", "text",
 * "note". `forNew` is true when nothing is selected (the panel is setting the style of the NEXT
 * element): new notes always start at the default text size, so that control is only for a selected note.
 * Notes have their own colour (`noteColor`, seven choices); everything else uses `color`.
 */
export function visibleStyleFields(kind, forNew = false) {
  switch (kind) {
    case "pen":
      return { ...NO_FIELDS, color: true, width: true, opacity: true };
    case "line":
    case "arrow":
      return { ...NO_FIELDS, color: true, width: true };
    case "rect":
    case "ellipse":
      return { ...NO_FIELDS, color: true, width: true, fill: true };
    case "text":
      return { ...NO_FIELDS, color: true, fontSize: true };
    case "note":
      return { ...NO_FIELDS, noteColor: true, fontSize: !forNew };
    default:
      return { ...NO_FIELDS };
  }
}

/** The style-panel kind of an element. */
export function kindOfElement(element) {
  if (element.type === "stroke") return "pen";
  if (element.type === "shape") return element.data.kind;
  return element.type;
}

/** The style an element currently has, in the panel's own words. */
export function styleOfElement(element) {
  const { data } = element;
  switch (element.type) {
    case "stroke":
      return { color: data.color, width: data.width, opacity: data.opacity };
    case "shape":
      return { color: data.stroke, width: data.strokeWidth, fill: data.fill };
    case "note":
      return { noteColor: data.color, fontSize: data.fontSize };
    default:
      return { color: data.color, fontSize: data.fontSize };
  }
}

/**
 * Turn one change from the panel (for example { color: "#FF6B6B" }) into the patch for an element,
 * or null if the element has no such property (a width change means nothing for text).
 */
export function stylePatchFor(element, change) {
  const patch = {};
  const { type } = element;

  // Ink colour is for strokes, shapes and text; a note only takes one of its own seven colours.
  if ("color" in change && type !== "note") {
    patch[type === "shape" ? "stroke" : "color"] = change.color;
  }
  if ("noteColor" in change && type === "note") patch.color = change.noteColor;
  if ("width" in change && type === "stroke") patch.width = change.width;
  if ("width" in change && type === "shape") patch.strokeWidth = change.width;
  if ("opacity" in change && type === "stroke") patch.opacity = change.opacity;
  if ("fill" in change && type === "shape" && ["rect", "ellipse"].includes(element.data.kind)) {
    patch.fill = change.fill;
  }
  if ("fontSize" in change && (type === "text" || type === "note")) {
    patch.fontSize = change.fontSize;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

/** The part of the current style that a stroke has (what other people need to draw it live). */
export function pickStrokeStyle(style) {
  return { color: style.color, width: style.width, opacity: style.opacity };
}
