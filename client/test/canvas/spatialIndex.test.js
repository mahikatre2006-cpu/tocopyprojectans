import { describe, expect, it } from "vitest";
import { SpatialIndex } from "../../src/features/canvas/engine/spatialIndex.js";

const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const ids = (set) => [...set].sort();

describe("SpatialIndex", () => {
  it("finds an element when the query area is near it, and not when it is far away", () => {
    const index = new SpatialIndex();
    index.insert("a", box(10, 10, 50, 50));

    expect(ids(index.query(box(0, 0, 100, 100)))).toEqual(["a"]);
    expect(ids(index.query(box(5000, 5000, 6000, 6000)))).toEqual([]);
  });

  it("finds elements at negative positions", () => {
    const index = new SpatialIndex();
    index.insert("left", box(-900, -700, -800, -600));

    expect(ids(index.query(box(-1000, -800, -700, -500)))).toEqual(["left"]);
    expect(ids(index.query(box(0, 0, 100, 100)))).toEqual([]);
  });

  it("finds an element that spans several cells from any of them", () => {
    const index = new SpatialIndex();
    index.insert("wide", box(0, 0, 1500, 20)); // crosses three 512-unit cells

    for (const x of [10, 700, 1400])
      expect(ids(index.query(box(x, 0, x + 5, 5)))).toEqual(["wide"]);
  });

  it("remove makes an element unfindable and frees its cells", () => {
    const index = new SpatialIndex();
    index.insert("a", box(0, 0, 10, 10));
    index.remove("a");

    expect(ids(index.query(box(-100, -100, 100, 100)))).toEqual([]);
    expect(index.size).toBe(0);
    expect(index.cells.size).toBe(0); // no empty cells left behind
    expect(() => index.remove("a")).not.toThrow(); // removing again is harmless
  });

  it("inserting an id again moves it (an element that was dragged)", () => {
    const index = new SpatialIndex();
    index.insert("a", box(0, 0, 10, 10));
    index.insert("a", box(5000, 5000, 5010, 5010));

    expect(ids(index.query(box(0, 0, 100, 100)))).toEqual([]);
    expect(ids(index.query(box(4990, 4990, 5100, 5100)))).toEqual(["a"]);
    expect(index.size).toBe(1);
  });

  it("an enormous element is always offered, wherever the query is", () => {
    const index = new SpatialIndex();
    index.insert("huge", box(-40_000, -40_000, 40_000, 40_000));
    index.insert("small", box(0, 0, 10, 10));

    expect(ids(index.query(box(30_000, 30_000, 30_010, 30_010)))).toEqual(["huge"]);
    expect(ids(index.query(box(0, 0, 5, 5)))).toEqual(["huge", "small"]);

    index.remove("huge");
    expect(ids(index.query(box(30_000, 30_000, 30_010, 30_010)))).toEqual([]);
  });

  it("handles many elements and only returns the ones in the area", () => {
    const index = new SpatialIndex();
    for (let i = 0; i < 5000; i++) index.insert(`e${i}`, box(i * 100, 0, i * 100 + 50, 50));

    const found = index.query(box(0, 0, 999, 50)); // the first ~10 columns of elements
    expect(found.size).toBeLessThan(40);
    expect(found.has("e0")).toBe(true);
    expect(found.has("e4999")).toBe(false);
  });

  it("clear empties everything", () => {
    const index = new SpatialIndex();
    index.insert("a", box(0, 0, 10, 10));
    index.insert("b", box(-40_000, -40_000, 40_000, 40_000));
    index.clear();

    expect(index.size).toBe(0);
    expect(index.query(box(-50_000, -50_000, 50_000, 50_000)).size).toBe(0);
  });
});
