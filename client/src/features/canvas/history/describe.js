// A short name for an undo step, like "Move note" or "Delete 3 items" (PRD M11-07), made from the
// operations of one gesture. Shown in the button tooltips: "Undo: Move note".

const SHAPE_NAMES = { rect: "rectangle", ellipse: "ellipse", line: "line", arrow: "arrow" };
// Things you draw with a pen or shape tool are "drawn"; text and notes are "added".
const DRAWN = new Set(["stroke", "rectangle", "ellipse", "line", "arrow"]);
const SIZE_FIELDS = ["w", "h", "x2", "y2"];
const POSITION_FIELDS = ["x", "y"];

/** What a person would call this element: "stroke", "note", "rectangle", ... */
export function nameOfElement(type, data) {
  if (type === "shape") return SHAPE_NAMES[data?.kind] ?? "shape";
  return type ?? "item"; // stroke, text, note
}

/** The kind of change an update makes, from the fields it touches. */
function updateVerb(patches) {
  const fields = new Set(patches.flatMap((patch) => Object.keys(patch)));
  const only = (allowed) => [...fields].every((field) => allowed.includes(field));

  if (only(POSITION_FIELDS)) return "Move";
  if (only([...POSITION_FIELDS, ...SIZE_FIELDS])) return "Resize";
  if (only(["z"])) return "Reorder";
  if (only(["text"])) return "Edit text";
  if (fields.has("text")) return "Edit";
  return "Change style";
}

/**
 * The name of a step.
 *   ops      what was done (create / update / delete operations)
 *   inverse  what undoes it (used to learn what a deleted element was)
 *   typeOf   (id) => { type, data } for an element that still exists
 */
export function describeStep(ops, inverse, typeOf) {
  if (ops.length === 0) return "Edit board";

  const kinds = new Set(ops.map((op) => op.kind));
  const ids = new Set(ops.map((op) => op.id));

  // One kind of change to one or more elements.
  if (kinds.size === 1) {
    const [kind] = kinds;

    let names;
    if (kind === "create") names = ops.map((op) => nameOfElement(op.type, op.data));
    else if (kind === "delete") {
      const gone = new Map(inverse.filter((op) => op.kind === "create").map((op) => [op.id, op]));
      names = ops.map((op) => nameOfElement(gone.get(op.id)?.type, gone.get(op.id)?.data));
    } else {
      names = [...ids].map((id) => {
        const element = typeOf(id);
        return nameOfElement(element?.type, element?.data);
      });
    }

    const single = ids.size === 1;
    const noun = single ? names[0] : `${ids.size} items`;
    if (kind === "create") return `${single && DRAWN.has(names[0]) ? "Draw" : "Add"} ${noun}`;
    if (kind === "delete") return `Delete ${noun}`;
    const verb = updateVerb(ops.map((op) => op.patch));
    return verb === "Edit text" && noun === "text" ? verb : `${verb} ${noun}`; // not "Edit text text"
  }

  return `Change ${ids.size === 1 ? "item" : `${ids.size} items`}`;
}
