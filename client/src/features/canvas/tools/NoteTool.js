import { MAX_TEXT_CHARS, NOTE_DEFAULT_FONT_SIZE, NOTE_DEFAULT_SIZE } from "@boardly/shared";
import { newId } from "../ids.js";
import { clampToWorld } from "./shapeDraft.js";
import { Tool } from "./Tool.js";

/** A press that moves less than this (screen pixels) before it is released is a click. */
const CLICK_SLOP_PX = 5;

/**
 * Click on the board to put a sticky note there and start typing in it; click on an existing note
 * to edit it. Enter places a note in the middle of the screen (for people not using a mouse).
 *
 * The note is not stored until the editor closes (see commitNoteEdit), so a note you give up on
 * leaves no trace - not even in the undo history.
 */
export class NoteTool extends Tool {
  downAt = null; // screen position of the press
  ignoreClick = false; // this press only closed the text box (see below)

  get cursor() {
    return "crosshair";
  }

  onPointerDown(event) {
    this.downAt = event.screen;
    // Pressing the board while a text box is open closes that box first. That press should only
    // close it, not also drop another note.
    this.ignoreClick = this.context.editorJustClosed();
  }

  onPointerUp(event) {
    const start = this.downAt;
    this.downAt = null;
    if (!start || this.ignoreClick) return;
    if (Math.hypot(event.screen.x - start.x, event.screen.y - start.y) > CLICK_SLOP_PX) return;

    const hit = this.context.engine.hitTest(event.world);
    if (hit?.type === "note") {
      this.context.openTextEditor(noteEditFor(hit));
      return;
    }
    this.placeNote(event.world);
  }

  onKeyDown(event) {
    if (event.key !== "Enter") return false;
    const { engine } = this.context;
    const { width, height } = engine.size;
    this.placeNote(engine.screenToWorld({ x: width / 2, y: height / 2 }));
    return true;
  }

  onPointerCancel() {
    this.downAt = null;
  }

  onDeactivate() {
    this.downAt = null;
  }

  /** Open the editor on a new, not yet stored note centred on a board position. */
  placeNote(centre) {
    const style = this.context.getStyle();
    this.context.openTextEditor({
      kind: "note",
      id: null,
      x: clampToWorld(centre.x - NOTE_DEFAULT_SIZE / 2),
      y: clampToWorld(centre.y - NOTE_DEFAULT_SIZE / 2),
      w: NOTE_DEFAULT_SIZE,
      h: NOTE_DEFAULT_SIZE,
      text: "",
      color: style.noteColor,
      fontSize: NOTE_DEFAULT_FONT_SIZE,
    });
  }
}

/** What the text box needs to edit an existing note. */
export function noteEditFor(element) {
  const { x, y, w, h, text, color, fontSize } = element.data;
  return { kind: "note", id: element.id, x, y, w, h, text, color, fontSize };
}

/**
 * Save what was typed in a note's box.
 *   new note   -> create it. An empty note is a normal note (people use blank ones as placeholders) -
 *                 except when the box was closed with Esc and nothing was typed: that is somebody
 *                 backing out, so nothing is created.
 *   existing   -> update its text. Emptying a note does NOT delete it.
 * Returns the operations that were applied (possibly none).
 */
export function commitNoteEdit(store, edit, typed, { escaped = false } = {}) {
  const text = typed.replace(/\s+$/, "").slice(0, MAX_TEXT_CHARS);

  if (edit.id) {
    if (!store.has(edit.id)) return []; // deleted (by someone else, say) while being edited
    if (text === edit.text) return [];
    return store.apply([{ kind: "update", id: edit.id, patch: { text } }]).applied;
  }

  if (escaped && text.trim() === "") return [];
  const { x, y, w, h, color, fontSize } = edit;
  return store.apply([
    {
      kind: "create",
      id: newId(),
      type: "note",
      z: store.nextZ(),
      data: { x, y, w, h, text, color, fontSize },
    },
  ]).applied;
}
