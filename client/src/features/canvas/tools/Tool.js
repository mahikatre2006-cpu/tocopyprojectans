/**
 * The shape every tool has. A tool is a small object that reacts to the pointer and keyboard while
 * it is the active tool; the ToolController (one level up) picks the right tool and forwards events.
 *
 * What a tool receives in `context`:
 *   engine                   the CanvasEngine (hit tests, viewport, temporary looks)
 *   store                    the ElementStore - the ONLY way to change the board is store.apply(ops)
 *   getStyle()               the current default style { color, width, opacity, fill, fontSize }
 *   getSelection()           ids of the selected elements
 *   setSelection(ids)        change the selection
 *   openTextEditor(edit)     show the text box (see TextEditor.jsx)
 *   broadcast                shows other people what is happening before it is committed:
 *                            strokeProgress(id, style, points, { end, cancel }), elementPreview(id, patch),
 *                            elementPreviewEnd(restore)
 *
 * Pointer events are the engine's: { phase, world, screen, points, shiftKey, ... } (see input.js).
 * A tool never draws on the board directly: while a gesture is going on it paints a preview in
 * paint(), and when the gesture ends it makes ONE store.apply() call.
 */
export class Tool {
  constructor(context) {
    this.context = context;
  }

  /** The CSS cursor shown over the board while this tool is active. */
  get cursor() {
    return "default";
  }

  onActivate() {}
  /** Also called when a gesture must be dropped (tool switch, Esc, second finger). */
  onDeactivate() {}

  onPointerDown() {}
  onPointerMove() {}
  onPointerUp() {}
  /** The gesture was interrupted: forget it, change nothing. */
  onPointerCancel() {}
  /** The pointer moved without being pressed. */
  onHover() {}
  /** The pointer left the board. */
  onLeave() {}
  /** A key was pressed. Return true if the tool used it (the controller then stops it reaching the page). */
  onKeyDown() {
    return false;
  }

  /** Draw the preview of the gesture in progress. ctx is in world coordinates; view = { zoom, layout }. */
  paint() {}
}
