// The keyboard shortcuts, as shown in the Shortcuts dialog (PRD Appendix A). Keep this list in
// step with the handlers in tools/ToolController.js, engine/input.js and BoardCanvas.jsx.

export const SHORTCUT_GROUPS = Object.freeze([
  {
    title: "Tools",
    items: [
      [
        "Select, Pen, Rectangle, Ellipse, Line, Arrow, Text, Note, Eraser",
        "V  P  R  O  L  A  T  N  E",
      ],
      ["Hand (move around the board)", "H, or hold Space and drag"],
    ],
  },
  {
    title: "Moving around",
    items: [
      ["Zoom in, zoom out, 100 %, fit everything", "+  -  0  1"],
      ["Zoom with the mouse or trackpad", "Ctrl or ⌘ + wheel, or pinch"],
      ["Move around with the keyboard", "Hold Space + arrow keys"],
      ["Show or hide the outline panel", "Ctrl or ⌘ + \\"],
    ],
  },
  {
    title: "Editing",
    items: [
      ["Undo, redo", "Ctrl or ⌘ + Z, then Ctrl or ⌘ + Shift + Z (or Ctrl + Y)"],
      ["Go to the next or previous item", "Tab, Shift + Tab (with the board focused)"],
      ["Edit the selected text or note", "Enter (finish with Ctrl + Enter or Esc)"],
      [
        "Add a note or text in the middle of the screen",
        "Choose the Note or Text tool, then Enter",
      ],
      ["Move the selection", "Arrow keys (1 unit), Shift + arrow keys (10 units)"],
      ["Delete the selection", "Delete or Backspace"],
      ["Deselect, or stop what you are doing", "Esc"],
      ["Leave the board with the keyboard", "Esc, then Tab (or Shift + Tab)"],
      ["Square, circle or 15° line", "Hold Shift while dragging"],
    ],
  },
  {
    title: "Other",
    items: [
      ["Export the board as a PNG image", "Ctrl or ⌘ + Shift + E"],
      ["Show this list", "?"],
    ],
  },
]);

export const SHORTCUT_NOTES = Object.freeze([
  "Shortcuts are switched off while you are typing in a text box.",
  "With view-only access you can use the Hand, zoom, export and this list.",
  "Freehand drawing needs a mouse, trackpad, pen or finger; the outline panel and Tab give keyboard access to everything already on the board.",
]);
