import { commitNoteEdit, noteEditFor } from "./NoteTool.js";
import { commitTextEdit, editFor } from "./TextTool.js";

// Text and sticky notes are typed in the same floating box. These two functions pick the right
// behaviour for either, so the box and the Select tool do not need to know the difference.

/** Can this element be typed into? */
export const isEditable = (element) => element?.type === "text" || element?.type === "note";

/** What the text box needs to edit an existing text or note element. */
export const editorFor = (element) =>
  element.type === "note" ? noteEditFor(element) : editFor(element);

/** Save what was typed. `escaped` is true when the box was closed with Esc. */
export function commitEdit(store, edit, typed, { escaped = false } = {}) {
  return edit.kind === "note"
    ? commitNoteEdit(store, edit, typed, { escaped })
    : commitTextEdit(store, edit, typed);
}
