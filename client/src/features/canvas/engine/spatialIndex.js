/**
 * A "which elements are near here?" lookup, so the engine never has to look at every element.
 *
 * The board is cut into square cells (512 x 512 world units). Each element is filed under every
 * cell its bounding box touches. To find what is inside an area, we only open the cells that area
 * touches. That makes drawing and hit-testing cost depend on what is on screen, not on how big the
 * whole board is.
 *
 * An element that would touch a huge number of cells (a very long line) goes on a short
 * "always check" list instead of being filed in hundreds of cells.
 */

const CELL_SIZE = 512;
const MAX_CELLS_PER_ELEMENT = 64;

const cellOf = (value) => Math.floor(value / CELL_SIZE);
const keyOf = (cx, cy) => `${cx},${cy}`;

export class SpatialIndex {
  constructor() {
    this.cells = new Map(); // "cx,cy" -> Set of element ids
    this.entries = new Map(); // element id -> { keys: [...] } or { big: true }
    this.big = new Set(); // ids of elements too large to file in cells
  }

  get size() {
    return this.entries.size;
  }

  /** File an element under its bounding box. Calling it again for the same id moves it. */
  insert(id, bounds) {
    if (this.entries.has(id)) this.remove(id);

    const minCx = cellOf(bounds.minX);
    const maxCx = cellOf(bounds.maxX);
    const minCy = cellOf(bounds.minY);
    const maxCy = cellOf(bounds.maxY);

    if ((maxCx - minCx + 1) * (maxCy - minCy + 1) > MAX_CELLS_PER_ELEMENT) {
      this.big.add(id);
      this.entries.set(id, { big: true });
      return;
    }

    const keys = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = keyOf(cx, cy);
        let cell = this.cells.get(key);
        if (!cell) this.cells.set(key, (cell = new Set()));
        cell.add(id);
        keys.push(key);
      }
    }
    this.entries.set(id, { keys });
  }

  remove(id) {
    const entry = this.entries.get(id);
    if (!entry) return;

    if (entry.big) {
      this.big.delete(id);
    } else {
      for (const key of entry.keys) {
        const cell = this.cells.get(key);
        cell.delete(id);
        if (cell.size === 0) this.cells.delete(key); // do not keep empty cells around
      }
    }
    this.entries.delete(id);
  }

  clear() {
    this.cells.clear();
    this.entries.clear();
    this.big.clear();
  }

  /**
   * Ids of the elements that MIGHT touch the rectangle (every element in the cells it overlaps).
   * It can include a few that are close but not actually inside - callers do an exact check.
   */
  query(rect) {
    const found = new Set(this.big);

    const minCx = cellOf(rect.minX);
    const maxCx = cellOf(rect.maxX);
    const minCy = cellOf(rect.minY);
    const maxCy = cellOf(rect.maxY);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const cell = this.cells.get(keyOf(cx, cy));
        if (cell) for (const id of cell) found.add(id);
      }
    }
    return found;
  }
}
