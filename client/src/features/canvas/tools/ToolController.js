import { announce } from "../../../store/announceStore.js";
import { compareElements } from "../engine/geometry.js";
import { isTyping } from "../engine/input.js";
import { describeElement } from "../outline/describeElement.js";
import { stylePatchFor } from "../styleMapping.js";
import { EraserTool } from "./EraserTool.js";
import { NoteTool } from "./NoteTool.js";
import { PenTool } from "./PenTool.js";
import { SelectTool } from "./SelectTool.js";
import { ShapeTool } from "./ShapeTool.js";
import { TextTool } from "./TextTool.js";
import { TOOL_BY_KEY, toolEditsBoard } from "./toolInfo.js";

// Pressing the board closes an open text box (it loses focus) a moment before the tools hear about
// the press. A press within this many milliseconds of the box closing is the one that closed it.
const EDITOR_CLOSE_WINDOW_MS = 150;

// Used when nobody is listening (a board that is not shared live): every call does nothing.
const NO_BROADCAST = Object.freeze({
  strokeProgress() {},
  elementPreview() {},
  elementPreviewEnd(_restore) {},
});

/**
 * The glue between the board, the tools and the UI state. It
 *   - keeps the engine showing what is in the ElementStore,
 *   - forwards pointer and key events to whichever tool is active,
 *   - switches tools (keyboard shortcuts or the toolbar), sets the cursor and the overlay painter,
 *   - ignores everything that would change the board when the user may only view it.
 *
 * `ui` is the canvas UI store (store/canvasUi.js): anything with getState() and subscribe().
 * `onExport` (optional) is called for Ctrl/Cmd+Shift+E (export as PNG; every role may).
 * `history` (optional) is the undo/redo History: Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z or Ctrl+Y redoes.
 * `broadcast` (optional) is how tools show other people what they are drawing (BoardSync.broadcast);
 * `extraPaint` (optional) draws more on the overlay, namely what OTHER people are drawing right now.
 */
export class ToolController {
  constructor({
    engine,
    store,
    container,
    ui,
    broadcast = NO_BROADCAST,
    extraPaint = null,
    history = null,
    onExport = null,
  }) {
    this.engine = engine;
    this.store = store;
    this.ui = ui;
    this.container = container;
    this.history = history;
    this.onExport = onExport;
    this.activeId = null;
    this.active = null;

    const context = {
      engine,
      store,
      getStyle: () => ui.getState().style,
      getSelection: () => ui.getState().selection,
      setSelection: (ids) => ui.getState().setSelection(ids),
      broadcast,
      openTextEditor: (edit) => ui.getState().openTextEdit(edit),
      // True when the press happening right now is the one that just closed the text box.
      editorJustClosed: () => Date.now() - ui.getState().textClosedAt < EDITOR_CLOSE_WINDOW_MS,
    };
    this.tools = {
      select: new SelectTool(context),
      pen: new PenTool(context),
      rect: new ShapeTool(context, "rect"),
      ellipse: new ShapeTool(context, "ellipse"),
      line: new ShapeTool(context, "line"),
      arrow: new ShapeTool(context, "arrow"),
      text: new TextTool(context),
      note: new NoteTool(context),
      eraser: new EraserTool(context),
    };

    // Show what is in the store, and keep showing it as it changes.
    engine.setElements(store.list());
    this.stopStore = store.subscribe((change) => this.onStoreChange(change));
    this.stopPointer = engine.on("pointer", (event) => this.onPointer(event));
    this.stopUi = ui.subscribe((state, previous) => this.onUiChange(state, previous));

    this.onKeyDown = (event) => this.handleKey(event);
    this.onLeave = () => this.active?.onLeave();
    container.addEventListener("keydown", this.onKeyDown);
    engine.overlayCanvas.addEventListener?.("pointerleave", this.onLeave);

    engine.setOverlayPainter((ctx, { viewport }) => {
      const view = { zoom: viewport.zoom, layout: engine.layout };
      extraPaint?.(ctx, view);
      this.active?.paint(ctx, view);
    });

    this.activate(ui.getState().activeTool);
  }

  // --- tools --------------------------------------------------------------------------------------

  /** Make a tool the active one. A gesture in progress with the old tool is cancelled, not committed. */
  activate(id) {
    this.active?.onDeactivate();
    this.activeId = id;
    this.active = this.tools[id] ?? null; // "hand" has no tool object: the engine pans by itself

    this.engine.setPanMode(id === "hand");
    this.engine.setCursor(this.active?.cursor ?? "default");
    this.active?.onActivate();
    this.engine.invalidateOverlay();
  }

  // --- events -------------------------------------------------------------------------------------

  onPointer(event) {
    // Viewers never reach a drawing tool. (The server refuses their changes too - this is just
    // so the interface does not pretend otherwise.)
    if (!this.ui.getState().canEdit || !this.active) return;

    switch (event.phase) {
      case "down":
        return this.active.onPointerDown(event);
      case "move":
        return this.active.onPointerMove(event);
      case "up":
        return this.active.onPointerUp(event);
      case "cancel":
        return this.active.onPointerCancel(event);
      case "hover":
        return this.active.onHover(event);
      default:
        return undefined;
    }
  }

  handleKey(event) {
    if (isTyping(event.target)) return; // typing in the text box must not switch tools
    // The container also holds buttons (zoom, note colours). Keys pressed on THOSE belong to the
    // buttons: Tab must move on, Enter must press them. Only act when the board itself has focus.
    if (event.target !== this.container) return;

    // Remember whether the key BEFORE this one was Esc (see handleSelectionCycleKey). Pressing only
    // a modifier (Shift on the way to Shift+Tab) does not count as "another key".
    const afterEscape = this.afterEscape;
    if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) {
      this.afterEscape = event.key === "Escape";
    }

    const { canEdit, setTool } = this.ui.getState();
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey;

    if (this.handleExportKey(event)) return;
    if (this.handleSelectionCycleKey(event, afterEscape)) return;
    if (this.handleHistoryKey(event)) return;

    const tool = plain && event.key.length === 1 ? TOOL_BY_KEY[event.key.toLowerCase()] : null;
    if (tool) {
      if (canEdit || !toolEditsBoard(tool.id)) {
        setTool(tool.id);
        event.preventDefault();
      }
      return;
    }

    if (!canEdit) return;
    if (this.active?.onKeyDown(event)) event.preventDefault();
  }

  /**
   * Tab / Shift+Tab walk the selection through the elements in drawing order (PRD M13-06): the
   * keyboard way to pick something on the board. Past the last (or first) element Tab is let
   * through, so focus can leave the board. Each stop is announced and scrolled into view.
   *
   * On a big board that would be a long way out, so there is a shortcut: Esc, then Tab, leaves the
   * board at once (a keyboard user must never be trapped - WCAG 2.1.2).
   */
  handleSelectionCycleKey(event, afterEscape = false) {
    if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (!this.ui.getState().canEdit) return false;
    if (afterEscape) return false;

    const list = this.store.list().sort(compareElements);
    if (list.length === 0) return false;

    const [selected] = this.ui.getState().selection;
    const at = selected ? list.findIndex((element) => element.id === selected) : -1;
    const step = event.shiftKey ? -1 : 1;
    const next = at === -1 ? (step === 1 ? 0 : list.length - 1) : at + step;

    if (next < 0 || next >= list.length) {
      // Walked off the end: let focus move on. The selection stays, so the style panel (the next
      // stop) still changes the element that was chosen. Esc clears it.
      return false;
    }
    event.preventDefault();
    this.selectElement(
      list[next].id,
      `${describeElement(list[next])} (${next + 1} of ${list.length})`,
    );
    return true;
  }

  /** Select one element with the Select tool, bring it into view and say what it is. */
  selectElement(id, message) {
    const element = this.store.get(id);
    if (!element) return;
    const { activeTool, canEdit, setTool, setSelection } = this.ui.getState();
    if (canEdit) {
      if (activeTool !== "select") setTool("select"); // changing tool clears the selection...
      setSelection([id]); // ...so select afterwards
    }
    this.engine.reveal(id); // a viewer cannot select (no tools), but can still be taken there
    announce(message ?? `Selected: ${describeElement(element)}`);
  }

  /** Ctrl/Cmd+Shift+E exports the board as a PNG - for viewers too. True if the key was that. */
  handleExportKey(event) {
    if (!this.onExport || !(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey) {
      return false;
    }
    if (event.key.toLowerCase() !== "e") return false;
    event.preventDefault();
    this.onExport();
    return true;
  }

  /** Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo (PRD M11-07). True if the key was one of those. */
  handleHistoryKey(event) {
    if (!this.history || (!event.ctrlKey && !event.metaKey) || event.altKey) return false;
    const key = event.key.toLowerCase();
    const isUndo = key === "z" && !event.shiftKey;
    const isRedo = (key === "z" && event.shiftKey) || key === "y";
    if (!isUndo && !isRedo) return false;

    event.preventDefault(); // the browser must not do its own undo / history navigation
    if (isUndo) this.history.undo();
    else this.history.redo();
    return true;
  }

  onUiChange(state, previous) {
    // The text box closed: give the keyboard back to the board (focus would otherwise fall to the
    // top of the page, and a keyboard user would have to Tab all the way back).
    if (previous.textEdit && !state.textEdit) this.restoreFocus();
    if (state.activeTool !== previous.activeTool) this.activate(state.activeTool);
    if (!state.canEdit && previous.canEdit) this.activate("hand");
    if (state.selection !== previous.selection || state.style !== previous.style) {
      this.engine.invalidateOverlay();
    }
  }

  /** The store changed: show it, and forget selected elements that no longer exist. */
  onStoreChange(change) {
    const { engine, store, ui } = this;

    if (change.reset) {
      engine.setElements(change.upserted);
    } else {
      for (const element of change.upserted) engine.upsert(element);
      for (const id of change.removed) engine.remove(id);
    }

    const { selection, setSelection } = ui.getState();
    const stillThere = selection.filter((id) => store.has(id));
    if (stillThere.length !== selection.length) setSelection(stillThere);
    engine.invalidateOverlay();
  }

  /** Put keyboard focus on the board if it was lost (never take it from something the person chose). */
  restoreFocus() {
    if (typeof document === "undefined") return;
    setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body) this.container.focus?.();
    }, 0);
  }

  // --- style --------------------------------------------------------------------------------------

  /**
   * The style panel changed something, e.g. { color: "#FF6B6B" }.
   * With a selection it restyles the selected elements (fields an element does not have are
   * skipped); without one it sets the style for new elements.
   */
  applyStyle(change) {
    const { selection, setStyle } = this.ui.getState();
    if (selection.length === 0) {
      setStyle(change);
      return;
    }

    const ops = selection.flatMap((id) => {
      const element = this.store.get(id);
      const patch = element ? stylePatchFor(element, change) : null;
      return patch ? [{ kind: "update", id, patch }] : [];
    });
    if (ops.length > 0) this.store.apply(ops);
  }

  // --- tidy up ------------------------------------------------------------------------------------

  destroy() {
    this.active?.onDeactivate();
    this.stopStore();
    this.stopPointer();
    this.stopUi();
    this.container.removeEventListener("keydown", this.onKeyDown);
    this.engine.overlayCanvas.removeEventListener?.("pointerleave", this.onLeave);
    this.engine.setOverlayPainter(null);
    this.engine.setDimmed([]);
    this.engine.setHidden([]);
    this.engine.setPanMode(false);
    this.engine.setCursor(undefined);
  }
}
