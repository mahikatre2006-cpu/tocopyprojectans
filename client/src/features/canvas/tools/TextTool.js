import { MAX_TEXT_CHARS } from "@boardly/shared";
import { newId } from "../ids.js";
import { clampToWorld } from "./shapeDraft.js";
import { Tool } from "./Tool.js";

/** A press that moves less than this (screen pixels) before it is released is a click. */
const CLICK_SLOP_PX = 5;

/**
 * Click on the board to start typing there; click on existing text to edit it. The typing itself
 * happens in a normal <textarea> (TextEditor.jsx); this tool only decides WHERE it opens.
 */
export class TextTool extends Tool {
  downAt = null; // screen position of the press
  ignoreClick = false; // this press only closed the text box

  get cursor() {
    return "text";
  }

  onPointerDown(event) {
    this.downAt = event.screen;
    this.ignoreClick = this.context.editorJustClosed(); // that press should only close the box
  }

  onPointerUp(event) {
    const start = this.downAt;
    this.downAt = null;
    if (!start || this.ignoreClick) return;
    if (Math.hypot(event.screen.x - start.x, event.screen.y - start.y) > CLICK_SLOP_PX) return;

    const { engine, getStyle, openTextEditor } = this.context;

    const hit = engine.hitTest(event.world);
    if (hit?.type === "text") {
      openTextEditor(editFor(hit));
      return;
    }

    const style = getStyle();
    openTextEditor({
      id: null,
      x: clampToWorld(event.world.x),
      y: clampToWorld(event.world.y),
      text: "",
      fontSize: style.fontSize,
      color: style.color,
      w: null,
    });
  }

  /** Enter puts a text box in the middle of the screen: the keyboard way to add text (PRD M13-06). */
  onKeyDown(event) {
    if (event.key !== "Enter") return false;
    const { engine, getStyle, openTextEditor } = this.context;
    const centre = engine.viewCentre();
    const style = getStyle();
    openTextEditor({
      id: null,
      x: clampToWorld(centre.x),
      y: clampToWorld(centre.y),
      text: "",
      fontSize: style.fontSize,
      color: style.color,
      w: null,
    });
    return true;
  }

  onPointerCancel() {
    this.downAt = null;
  }

  onDeactivate() {
    this.downAt = null;
  }
}

/** What the text editor needs to edit an existing text element. */
export function editFor(element) {
  const { x, y, text, fontSize, color, w } = element.data;
  return { id: element.id, x, y, text, fontSize, color, w };
}

/**
 * Save what was typed, as the right operation:
 *   new text     -> create (unless it is empty or only spaces: then nothing happens)
 *   existing     -> update the text (or delete the element if it was emptied)
 * Returns the operations that were applied (possibly none).
 */
export function commitTextEdit(store, edit, typed) {
  const text = typed.replace(/\s+$/, "").slice(0, MAX_TEXT_CHARS);
  const isEmpty = text.trim() === "";

  if (edit.id) {
    if (!store.has(edit.id)) return []; // it was deleted (by someone else, say) while being edited
    if (isEmpty) return store.apply([{ kind: "delete", id: edit.id }]).applied;
    if (text === edit.text) return [];
    return store.apply([{ kind: "update", id: edit.id, patch: { text } }]).applied;
  }

  if (isEmpty) return [];
  const { x, y, fontSize, color, w } = edit;
  return store.apply([
    {
      kind: "create",
      id: newId(),
      type: "text",
      z: store.nextZ(),
      data: { x, y, text, fontSize, color, w },
    },
  ]).applied;
}
