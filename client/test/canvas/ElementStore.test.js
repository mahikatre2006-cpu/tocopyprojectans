import { describe, expect, it, vi } from "vitest";
import { ElementStore } from "../../src/features/canvas/ElementStore.js";
import { idOf, rectElement, strokeElement, textElement } from "./helpers.js";

const create = (element) => ({ kind: "create", ...element });

describe("ElementStore", () => {
  it("creates an element and tells listeners", () => {
    const store = new ElementStore();
    const listener = vi.fn();
    store.subscribe(listener);

    const { applied, rejected } = store.apply([create(strokeElement(1))]);

    expect(applied).toHaveLength(1);
    expect(rejected).toHaveLength(0);
    expect(store.get(idOf(1)).type).toBe("stroke");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].upserted.map((e) => e.id)).toEqual([idOf(1)]);
  });

  it("tells listeners once for a whole batch", () => {
    const store = new ElementStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.apply([create(strokeElement(1)), create(rectElement(2)), create(textElement(3))]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].upserted).toHaveLength(3);
  });

  it("rejects an invalid op without stopping the others", () => {
    const store = new ElementStore();
    const bad = create(strokeElement(1, { color: "not-a-colour" }));
    const { applied, rejected } = store.apply([bad, create(rectElement(2))]);
    expect(applied).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(store.has(idOf(1))).toBe(false);
    expect(store.has(idOf(2))).toBe(true);
  });

  it("does not tell listeners or bump the version when nothing was applied", () => {
    const store = new ElementStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.apply([{ kind: "delete", id: idOf(9) }]);
    expect(listener).not.toHaveBeenCalled();
    expect(store.version).toBe(0);
  });

  it("refuses a second create with the same id", () => {
    const store = new ElementStore([strokeElement(1)]);
    const { rejected } = store.apply([create(strokeElement(1))]);
    expect(rejected).toHaveLength(1);
  });

  it("updates part of an element and keeps the rest", () => {
    const store = new ElementStore([rectElement(1)]);
    store.apply([{ kind: "update", id: idOf(1), patch: { x: 50, fill: "#FFE066" } }]);
    expect(store.get(idOf(1)).data).toMatchObject({
      x: 50,
      fill: "#FFE066",
      w: 100,
      stroke: "#13A8FF",
    });
  });

  it("can change z with an update", () => {
    const store = new ElementStore([rectElement(1)]);
    store.apply([{ kind: "update", id: idOf(1), patch: { z: 77 } }]);
    expect(store.get(idOf(1)).z).toBe(77);
  });

  it("checks the RESULT of an update against the element's own type", () => {
    const store = new ElementStore([strokeElement(1)]);
    // `text` is a valid patch field, but a stroke has no text: nothing real would change.
    const { rejected } = store.apply([{ kind: "update", id: idOf(1), patch: { text: "hi" } }]);
    expect(rejected).toHaveLength(1);
    expect(store.get(idOf(1)).data).not.toHaveProperty("text");
  });

  it("rejects an update whose result would be invalid", () => {
    const store = new ElementStore([textElement(1)]);
    // fontSize is within the generic range but x pushes... use a width that the text type forbids
    const { rejected } = store.apply([{ kind: "update", id: idOf(1), patch: { w: 5 } }]);
    expect(rejected).toHaveLength(1);
    expect(store.get(idOf(1)).data.w).toBeNull();
  });

  it("rejects an update or delete of an element that does not exist", () => {
    const store = new ElementStore();
    const { rejected } = store.apply([
      { kind: "update", id: idOf(1), patch: { x: 1 } },
      { kind: "delete", id: idOf(2) },
    ]);
    expect(rejected).toHaveLength(2);
  });

  it("deletes and reports it", () => {
    const store = new ElementStore([strokeElement(1), strokeElement(2)]);
    const listener = vi.fn();
    store.subscribe(listener);
    store.apply([{ kind: "delete", id: idOf(1) }]);
    expect(store.has(idOf(1))).toBe(false);
    expect(listener.mock.calls[0][0].removed).toEqual([idOf(1)]);
  });

  it("an element created and deleted in one batch is reported as removed only", () => {
    const store = new ElementStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.apply([create(strokeElement(1)), { kind: "delete", id: idOf(1) }]);
    const change = listener.mock.calls[0][0];
    expect(change.upserted).toEqual([]);
    expect(change.removed).toEqual([idOf(1)]);
  });

  it("nextZ is above everything", () => {
    expect(new ElementStore().nextZ()).toBe(1);
    expect(new ElementStore([strokeElement(5), strokeElement(9)]).nextZ()).toBe(10);
  });

  it("replaceAll swaps the content, skips invalid elements and says it was a reset", () => {
    const store = new ElementStore([strokeElement(1)]);
    const listener = vi.fn();
    store.subscribe(listener);
    store.replaceAll([rectElement(2), { id: "x", type: "stroke", z: 1, data: {} }]);
    expect(store.list().map((e) => e.id)).toEqual([idOf(2)]);
    expect(listener.mock.calls[0][0].reset).toBe(true);
  });

  it("stops listening after unsubscribe", () => {
    const store = new ElementStore();
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    stop();
    store.apply([create(strokeElement(1))]);
    expect(listener).not.toHaveBeenCalled();
  });

  it("drops unknown fields from created data", () => {
    const store = new ElementStore();
    store.apply([create(strokeElement(1, { owner: "evil" }))]);
    expect(store.get(idOf(1)).data).not.toHaveProperty("owner");
  });
});
