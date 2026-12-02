import {
  ELEMENT_DATA_SCHEMAS,
  MAX_ELEMENTS_PER_BOARD,
  elementSchema,
  opSchema,
} from "@boardly/shared";

/**
 * The elements on the board, kept in one place.
 *
 * EVERY change goes through apply(ops). An op is one of (PRD §11):
 *   { kind: "create", id, type, z, data }    { kind: "update", id, patch }    { kind: "delete", id }
 *
 * apply() checks each op with the shared rules, applies the good ones and reports the rest. Having
 * a single doorway means later modules plug in without touching the tools: live sync (M8) sends
 * the applied ops to the server, and undo/redo (M11) records them.
 *
 * Whoever draws (the engine, React) listens with subscribe() and is told what changed.
 *
 * Changes made by OTHER people arrive through applyRemote() instead. They are applied the same way
 * but marked origin "remote", so the sync code does not send them back to the server.
 */
export class ElementStore {
  constructor(elements = []) {
    this.elements = new Map(); // id -> { id, type, z, data }
    this.listeners = new Set();
    this.version = 0; // goes up with every change; lets React notice cheaply
    for (const element of elements) this.load(element);
  }

  /** Replace everything (used when a board is loaded). Invalid elements are skipped. */
  replaceAll(elements) {
    this.elements.clear();
    for (const element of elements) this.load(element);
    this.version += 1;
    this.notify({ upserted: this.list(), removed: [], reset: true, ops: [], origin: "remote" });
  }

  load(element) {
    const parsed = elementSchema.safeParse(element);
    if (parsed.success) this.elements.set(parsed.data.id, parsed.data);
  }

  get(id) {
    return this.elements.get(id) ?? null;
  }

  has(id) {
    return this.elements.has(id);
  }

  get size() {
    return this.elements.size;
  }

  list() {
    return [...this.elements.values()];
  }

  /** A z value that puts a new element on top of everything. */
  nextZ() {
    let top = 0;
    for (const element of this.elements.values()) if (element.z > top) top = element.z;
    return top + 1;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(change) {
    this.listeners.forEach((listener) => listener(change));
  }

  /**
   * Apply a list of operations made on this computer.
   * Returns { applied: [op...], rejected: [{ op, reason }...] } - a bad op never stops the others.
   * Listeners are told once, after the whole batch, with
   *   { upserted, removed, reset, ops, inverse, track, origin }
   * where `inverse` is the list of operations that would undo exactly what was applied (in the
   * order they must run). Undo/redo (module M11) is built from it.
   *
   * `track: false` marks a change that must not become an undo step: undo and redo themselves, and
   * waiting changes being shown again after a reconnect.
   */
  apply(ops, { track = true } = {}) {
    const applied = [];
    const inverse = [];
    const rejected = [];
    const upserted = new Map();
    const removed = new Set();

    for (const op of ops) {
      const result = this.applyOne(op);
      if (result.error) {
        rejected.push({ op, reason: result.error });
        continue;
      }
      applied.push(result.op);
      inverse.unshift(result.inverse); // undoing runs backwards: the last change is undone first

      if (result.removedId) {
        upserted.delete(result.removedId);
        removed.add(result.removedId);
      } else {
        removed.delete(result.element.id);
        upserted.set(result.element.id, result.element);
      }
    }

    if (applied.length > 0) {
      this.version += 1;
      this.notify({
        upserted: [...upserted.values()],
        removed: [...removed],
        reset: false,
        ops: applied,
        inverse,
        track,
        origin: "local",
      });
    }
    return { applied, rejected };
  }

  /**
   * Apply operations that the server says other people made. The server is the truth, so this is
   * forgiving: a create over an existing id replaces it, deleting something already gone is fine.
   * Returns { missing: [ids] } - elements an update talked about that we do not have, which means
   * this board has drifted from the server and should be loaded again.
   */
  applyRemote(ops) {
    const upserted = new Map();
    const removed = new Set();
    const missing = [];

    for (const raw of ops) {
      const parsed = opSchema.safeParse(raw);
      if (!parsed.success) continue;
      const op = parsed.data;

      if (op.kind === "delete") {
        if (this.elements.delete(op.id)) {
          upserted.delete(op.id);
          removed.add(op.id);
        }
        continue;
      }

      let element;
      if (op.kind === "create") {
        element = { id: op.id, type: op.type, z: op.z, data: op.data };
      } else {
        const current = this.elements.get(op.id);
        element = current && this.mergeUpdate(current, op.patch);
        if (!element) {
          missing.push(op.id);
          continue;
        }
      }
      this.elements.set(element.id, element);
      removed.delete(element.id);
      upserted.set(element.id, element);
    }

    if (upserted.size > 0 || removed.size > 0) {
      this.version += 1;
      this.notify({
        upserted: [...upserted.values()],
        removed: [...removed],
        reset: false,
        ops,
        origin: "remote",
      });
    }
    return { missing };
  }

  applyOne(raw) {
    const parsed = opSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid operation." };
    const op = parsed.data;

    if (op.kind === "create") {
      if (this.elements.has(op.id)) return { error: "An element with this id already exists." };
      if (this.elements.size >= MAX_ELEMENTS_PER_BOARD) return { error: "The board is full." };
      const element = { id: op.id, type: op.type, z: op.z, data: op.data };
      this.elements.set(element.id, element);
      return { op, element, inverse: { kind: "delete", id: op.id } };
    }

    if (op.kind === "delete") {
      const previous = this.elements.get(op.id);
      if (!previous) return { error: "No such element." };
      this.elements.delete(op.id);
      // To bring it back we need the WHOLE element: same id, same place in the stacking order.
      const { id, type, z, data } = previous;
      return { op, removedId: op.id, inverse: { kind: "create", id, type, z, data } };
    }

    // update: merge the patch, then check the RESULT against the element's own type. This is what
    // stops, for example, a `text` patch from being slipped onto a stroke.
    const current = this.elements.get(op.id);
    if (!current) return { error: "No such element." };

    const element = this.mergeUpdate(current, op.patch);
    if (!element) return { error: "Invalid update." };
    this.elements.set(element.id, element);
    return {
      op,
      element,
      inverse: { kind: "update", id: op.id, patch: previousValues(current, element, op.patch) },
    };
  }

  /**
   * The element after a patch, or null when the patch is not valid for it. The merged result is
   * checked against the element's own type; fields that do not belong to the type are dropped, and
   * a patch that changes nothing real is refused so it does not look like an edit.
   */
  mergeUpdate(current, patch) {
    const { z, ...dataPatch } = patch;
    const merged = ELEMENT_DATA_SCHEMAS[current.type].safeParse({ ...current.data, ...dataPatch });
    if (!merged.success) return null;

    const touchesSomething =
      z !== undefined || Object.keys(dataPatch).some((key) => key in merged.data);
    if (!touchesSomething) return null;
    return { ...current, z: z ?? current.z, data: merged.data };
  }
}

/**
 * The values, before an update, of exactly the fields that update changed - so putting them back
 * undoes it and nothing else (a field somebody else changes meanwhile is not touched).
 */
function previousValues(before, after, patch) {
  const { z, ...dataPatch } = patch;
  const previous = {};
  for (const key of Object.keys(dataPatch)) {
    if (key in after.data) previous[key] = before.data[key];
  }
  if (z !== undefined) previous.z = before.z;
  return previous;
}
