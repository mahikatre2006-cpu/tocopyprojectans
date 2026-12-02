import { create } from "zustand";
import { DEFAULT_STYLE } from "../features/canvas/palette.js";
import { toolEditsBoard } from "../features/canvas/tools/toolInfo.js";

// Each time the text box opens it gets a new number, so React starts a fresh box every time.
let textSession = 0;

/**
 * What the person using the board has chosen: which tool, the style for new elements, what is
 * selected, and the text box that is open (if any). The drawing tools read this; the toolbar and
 * style panel show and change it.
 */
export const useCanvasUi = create((set, get) => ({
  activeTool: "pen",
  style: { ...DEFAULT_STYLE },
  selection: [], // ids of the selected elements
  // null, or what the text box is editing: a text { id|null, x, y, text, fontSize, color, w } or a
  // note { kind: "note", id|null, x, y, w, h, text, color, fontSize }.
  textEdit: null,
  textClosedAt: 0, // when the text box last closed (Date.now()), see editorJustClosed in ToolController
  canEdit: true, // false for viewers: only the Hand tool works

  /** Start fresh for a board: editors begin with the Pen, viewers with the Hand. */
  reset(canEdit) {
    set({
      activeTool: canEdit ? "pen" : "hand",
      style: { ...DEFAULT_STYLE },
      selection: [],
      textEdit: null,
      textClosedAt: 0,
      canEdit,
    });
  },

  /** The user's role changed: viewers fall back to the Hand tool and lose any open text box. */
  setCanEdit(canEdit) {
    if (canEdit === get().canEdit) return;
    set(canEdit ? { canEdit } : { canEdit, activeTool: "hand", selection: [], textEdit: null });
  },

  setTool(id) {
    if (!get().canEdit && toolEditsBoard(id)) return; // viewers cannot pick drawing tools
    set({ activeTool: id, selection: [] });
  },

  /** Change the style used for NEW elements. (Changing selected elements goes through the ToolController.) */
  setStyle(change) {
    set((state) => ({ style: { ...state.style, ...change } }));
  },

  setSelection(ids) {
    const current = get().selection;
    if (ids.length === current.length && ids.every((id, i) => id === current[i])) return;
    set({ selection: ids });
  },

  openTextEdit(edit) {
    set({ textEdit: { ...edit, session: ++textSession } });
  },

  closeTextEdit() {
    set({ textEdit: null, textClosedAt: Date.now() });
  },
}));
