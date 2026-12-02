import { UNDO_DEPTH } from "@boardly/shared";
import { describeStep } from "./describe.js";

export const PARTIAL_UNDO_NOTICE =
  "Some changes couldn't be undone because they were changed by someone else.";

/**
 * Undo and redo of YOUR OWN actions (PRD M11).
 *
 * Every local change goes through ElementStore.apply(), which also works out what would undo it.
 * History listens, and keeps one step per gesture: a stroke, a move, an eraser sweep over several
 * items, a colour change on a selection - because each of those is a single apply() call.
 *
 *   undoStack / redoStack   steps of { label, do: [ops], undo: [ops] }, at most 100 deep
 *
 * Undoing applies the step's inverse operations; redoing applies its original ones. Both go
 * through the normal pipeline (store.apply), so the server and everybody else see them like any
 * other edit - but marked `track: false` so they do not become steps themselves.
 *
 * Only local changes are recorded: other people's changes, previews, zoom and selection never are,
 * which is why undo can never touch somebody else's work. If part of a step no longer applies (the
 * element was deleted by someone else), that part is skipped, the rest still happens, and a gentle
 * notice is shown.
 *
 * Options: store (ElementStore), publish({ undoLabel, redoLabel }) for the buttons,
 * notify(message) for notices, report(message) to say what was undone or redone (screen readers),
 * enabled (false for viewers).
 * Each browser tab has its own history (PRD M11-09).
 */
export class History {
  constructor({
    store,
    publish = () => {},
    notify = () => {},
    report = () => {},
    enabled = true,
    depth = UNDO_DEPTH,
  }) {
    this.store = store;
    this.publish = publish;
    this.notify = notify;
    this.report = report;
    this.enabled = enabled;
    this.depth = depth;
    this.undoStack = [];
    this.redoStack = [];
    this.replaying = false;
    this.stopListening = store.subscribe((change) => this.onChange(change));
    this.announce();
  }

  /** Viewers have no history; losing the right to edit empties it. */
  setEnabled(enabled) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
    this.announce();
  }

  destroy() {
    this.stopListening();
    this.clear();
  }

  get canUndo() {
    return this.enabled && this.undoStack.length > 0;
  }

  get canRedo() {
    return this.enabled && this.redoStack.length > 0;
  }

  // --- recording ----------------------------------------------------------------------------------

  onChange(change) {
    if (!this.enabled || this.replaying) return;
    if (change.reset || change.origin !== "local" || change.track === false) return;
    if (change.ops.length === 0) return;

    const byId = new Map(change.upserted.map((element) => [element.id, element]));
    const label = describeStep(change.ops, change.inverse, (id) => byId.get(id));
    this.undoStack.push({ label, do: change.ops, undo: change.inverse });
    if (this.undoStack.length > this.depth) this.undoStack.shift(); // the oldest step is forgotten
    this.redoStack = []; // a new action ends the redo chain
    this.announce();
  }

  // --- undo and redo -------------------------------------------------------------------------------

  /** Take back the latest step. Returns true if anything changed. */
  undo() {
    if (!this.canUndo) return false;
    const step = this.undoStack.pop();
    const changed = this.run(step.undo);
    if (changed) {
      this.redoStack.push(step); // nothing could be undone: the step is simply dropped
      this.report(`Undid: ${step.label}`);
    }
    this.announce();
    return changed;
  }

  /** Do again what was undone. Returns true if anything changed. */
  redo() {
    if (!this.canRedo) return false;
    const step = this.redoStack.pop();
    const changed = this.run(step.do);
    if (changed) {
      this.report(`Redid: ${step.label}`);
      this.undoStack.push(step);
      if (this.undoStack.length > this.depth) this.undoStack.shift();
    }
    this.announce();
    return changed;
  }

  /** Apply the operations of a step; whatever cannot be applied is skipped with a notice. */
  run(ops) {
    this.replaying = true;
    let result;
    try {
      result = this.store.apply(ops, { track: false });
    } finally {
      this.replaying = false;
    }
    if (result.rejected.length > 0) this.notify(PARTIAL_UNDO_NOTICE);
    return result.applied.length > 0;
  }

  announce() {
    this.publish({
      undoLabel: this.canUndo ? this.undoStack.at(-1).label : null,
      redoLabel: this.canRedo ? this.redoStack.at(-1).label : null,
    });
  }
}
