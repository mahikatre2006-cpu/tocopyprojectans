import { CANVAS_THEME } from "../engine/theme.js";
import { clampToWorld } from "./shapeDraft.js";
import { handleAt, handlesFor, resizePatch } from "./resize.js";
import { Tool } from "./Tool.js";
import { editorFor, isEditable } from "./editing.js";

const HANDLE_SIZE_PX = 8; // how big a handle is drawn
const HANDLE_REACH_PX = 14; // how close a press must be to grab it (a 28 px target, easy for fingers)
const DRAG_SLOP_PX = 3; // a press that moves less than this is a click, not a drag
const DOUBLE_CLICK_MS = 350;
const ARROW_KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Click to select the topmost element, drag to move it, drag a handle to resize it.
 * Delete / Backspace removes it, the arrow keys nudge it (Shift = 10 units), Esc deselects.
 * Double-click on text or a note, or Enter on one, edits it.
 *
 * While dragging, the engine shows the element at its new place straight away, but nothing is
 * stored yet. On release ONE update operation is applied (just { x, y }, or the resized fields).
 */
export class SelectTool extends Tool {
  gesture = null; // { type: "move" | "resize", original, ... } while the pointer is down
  lastClick = null; // { id, time } - to recognise a double-click

  get cursor() {
    return "default";
  }

  selectedElement() {
    const [id] = this.context.getSelection();
    return id ? this.context.store.get(id) : null;
  }

  onPointerDown(event) {
    const { engine, setSelection, openTextEditor } = this.context;
    const zoom = engine.getViewport().zoom;

    // A handle of the selected element wins over whatever is underneath it.
    const selected = this.selectedElement();
    if (selected) {
      const bounds = engine.bounds.get(selected.id);
      const handle =
        bounds && handleAt(handlesFor(selected, bounds), event.world, HANDLE_REACH_PX / zoom);
      if (handle) {
        this.gesture = { type: "resize", original: selected, handle: handle.id };
        return;
      }
    }

    const hit = engine.hitTest(event.world);
    if (!hit) {
      // Empty space: deselect, and dragging from here moves the view (the board is endless).
      setSelection([]);
      this.lastClick = null;
      this.gesture = { type: "pan", last: event.screen };
      engine.setCursor("grabbing");
      return;
    }

    const now = Date.now();
    const isDoubleClick =
      this.lastClick?.id === hit.id && now - this.lastClick.time < DOUBLE_CLICK_MS;
    if (isDoubleClick && isEditable(hit)) {
      this.lastClick = null;
      setSelection([hit.id]);
      openTextEditor(editorFor(hit));
      return;
    }

    this.lastClick = { id: hit.id, time: now };
    setSelection([hit.id]);
    this.gesture = {
      type: "move",
      original: hit,
      startWorld: event.world,
      startScreen: event.screen,
      moved: false,
    };
  }

  onPointerMove(event) {
    const gesture = this.gesture;
    if (!gesture) return;

    if (gesture.type === "pan") {
      this.context.engine.panBy(event.screen.x - gesture.last.x, event.screen.y - gesture.last.y);
      gesture.last = event.screen;
      return;
    }

    if (gesture.type === "move" && !gesture.moved) {
      const travelled = Math.hypot(
        event.screen.x - gesture.startScreen.x,
        event.screen.y - gesture.startScreen.y,
      );
      if (travelled < DRAG_SLOP_PX) return;
      gesture.moved = true;
    }

    const patch = this.patchFor(gesture, event);
    if (!patch) return;
    const { original } = gesture;
    this.context.engine.upsert({ ...original, data: { ...original.data, ...patch } });
    gesture.lastPatch = patch;
    this.context.broadcast.elementPreview(original.id, patch); // others see it move
  }

  onPointerUp(event) {
    const gesture = this.gesture;
    this.gesture = null;
    if (!gesture) return;
    if (gesture.type === "pan") {
      this.context.engine.setCursor(this.cursor ?? "default");
      return;
    }
    this.context.broadcast.elementPreviewEnd();
    if (gesture.type === "move" && !gesture.moved) return; // just a click: selection already done

    const patch = this.patchFor(gesture, event);
    const { original } = gesture;
    const changed = patch && Object.keys(patch).some((key) => patch[key] !== original.data[key]);

    if (changed) {
      const { rejected } = this.context.store.apply([{ kind: "update", id: original.id, patch }]);
      if (rejected.length === 0) return; // the store told the engine about the new element
    }
    this.context.engine.upsert(original); // nothing changed, or it was refused: show the original
  }

  onPointerCancel() {
    this.onDeactivate();
  }

  onDeactivate() {
    const gesture = this.gesture;
    this.gesture = null;
    if (!gesture) return;
    if (gesture.type === "pan") {
      this.context.engine.setCursor(this.cursor ?? "default");
      return;
    }
    this.context.engine.upsert(gesture.original);

    // Put the element back for the others as well.
    const back = gesture.lastPatch
      ? Object.fromEntries(
          Object.keys(gesture.lastPatch).map((key) => [key, gesture.original.data[key]]),
        )
      : null;
    this.context.broadcast.elementPreviewEnd(back && { id: gesture.original.id, patch: back });
  }

  /** What the drag has changed so far, as a patch. */
  patchFor(gesture, event) {
    if (gesture.type === "resize") {
      return resizePatch(gesture.original, gesture.handle, event.world, { shift: event.shiftKey });
    }
    const { data } = gesture.original;
    return {
      x: clampToWorld(round1(data.x + event.world.x - gesture.startWorld.x)),
      y: clampToWorld(round1(data.y + event.world.y - gesture.startWorld.y)),
    };
  }

  onKeyDown(event) {
    const { store, getSelection, setSelection } = this.context;
    const selection = getSelection();

    if (event.key === "Escape") {
      const wasBusy = this.gesture !== null || selection.length > 0;
      this.onDeactivate();
      setSelection([]);
      return wasBusy;
    }
    if (selection.length === 0) return false;

    if (event.key === "Delete" || event.key === "Backspace") {
      setSelection([]);
      store.apply(selection.map((id) => ({ kind: "delete", id })));
      return true;
    }

    if (event.key === "Enter" && selection.length === 1) {
      const element = store.get(selection[0]);
      if (!isEditable(element)) return false;
      this.context.openTextEditor(editorFor(element));
      return true;
    }

    const direction = ARROW_KEYS[event.key];
    if (direction) {
      const step = event.shiftKey ? 10 : 1;
      store.apply(
        selection.flatMap((id) => {
          const element = store.get(id);
          if (!element) return [];
          const patch = {
            x: clampToWorld(element.data.x + direction[0] * step),
            y: clampToWorld(element.data.y + direction[1] * step),
          };
          return [{ kind: "update", id, patch }];
        }),
      );
      return true;
    }
    return false;
  }

  /** The selection outline and, for a single element, its resize handles. */
  paint(ctx, view) {
    const { engine, getSelection } = this.context;
    const pixel = 1 / view.zoom; // one screen pixel in world units

    ctx.globalAlpha = 1;
    ctx.strokeStyle = CANVAS_THEME.selection;
    ctx.lineWidth = 1.5 * pixel;

    const ids = getSelection();
    for (const id of ids) {
      const bounds = engine.bounds.get(id);
      if (!bounds) continue;
      ctx.strokeRect(
        bounds.minX,
        bounds.minY,
        bounds.maxX - bounds.minX,
        bounds.maxY - bounds.minY,
      );
    }

    if (ids.length !== 1) return;
    const element = engine.getElement(ids[0]);
    const bounds = engine.bounds.get(ids[0]);
    if (!element || !bounds) return;

    const size = HANDLE_SIZE_PX * pixel;
    ctx.fillStyle = CANVAS_THEME.handleFill;
    for (const handle of handlesFor(element, bounds)) {
      ctx.fillRect(handle.x - size / 2, handle.y - size / 2, size, size);
      ctx.strokeRect(handle.x - size / 2, handle.y - size / 2, size, size);
    }
  }
}
