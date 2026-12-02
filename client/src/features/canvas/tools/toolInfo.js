// The list of tools: what the toolbar shows, which key picks each one, and the hint displayed while
// it is active.
//
// `editsBoard: false` marks a tool that never changes the board - viewers may use it.

export const TOOLS = Object.freeze([
  {
    id: "select",
    label: "Select",
    key: "V",
    hint: "Click an element to select it, drag to move it, drag a handle to resize. Delete removes it.",
  },
  { id: "pen", label: "Pen", key: "P", hint: "Click and drag to draw." },
  {
    id: "rect",
    label: "Rectangle",
    key: "R",
    hint: "Click and drag to draw a rectangle. Hold Shift for a square.",
  },
  {
    id: "ellipse",
    label: "Ellipse",
    key: "O",
    hint: "Click and drag to draw an ellipse. Hold Shift for a circle.",
  },
  {
    id: "line",
    label: "Line",
    key: "L",
    hint: "Click and drag to draw a line. Hold Shift to snap the angle.",
  },
  { id: "arrow", label: "Arrow", key: "A", hint: "Click and drag to draw an arrow." },
  {
    id: "text",
    label: "Text",
    key: "T",
    hint: "Click to type. Click existing text to edit it. Esc or Ctrl+Enter finishes.",
  },
  {
    id: "note",
    label: "Note",
    key: "N",
    hint: "Click to add a sticky note and type. Click a note to edit it. Enter adds one in the middle of the screen.",
  },
  { id: "eraser", label: "Eraser", key: "E", hint: "Drag over elements to erase them." },
  {
    id: "hand",
    label: "Hand",
    key: "H",
    hint: "Drag to move around the board. Holding Space does the same with any tool.",
    editsBoard: false,
  },
]);

export const TOOL_BY_ID = Object.freeze(Object.fromEntries(TOOLS.map((tool) => [tool.id, tool])));
export const TOOL_BY_KEY = Object.freeze(
  Object.fromEntries(TOOLS.map((tool) => [tool.key.toLowerCase(), tool])),
);

/** May this tool be used by someone who can only view the board? */
export const toolEditsBoard = (id) => TOOL_BY_ID[id]?.editsBoard !== false;
