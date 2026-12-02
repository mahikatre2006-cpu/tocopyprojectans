import { describe, expect, it } from "vitest";
import { diffSnapshots } from "../src/tools/verifyBoard.js";

const el = (id, z, data = { x: 0 }, rev = 1, type = "note") => ({ id, type, z, rev, data });

describe("diffSnapshots (the verify:board comparison)", () => {
  it("says two identical boards match", () => {
    const board = [el("a", 1), el("b", 2), el("c", 2)];
    expect(diffSnapshots(board, structuredClone(board))).toEqual({
      ok: true,
      missingInSocket: [],
      missingInDb: [],
      different: [],
      orderMismatch: false,
      duplicates: [],
    });
  });

  it("matches two empty boards", () => {
    expect(diffSnapshots([], []).ok).toBe(true);
  });

  it("lists elements that were stored but not received, and the other way round", () => {
    const result = diffSnapshots([el("a", 1), el("x", 3)], [el("a", 1), el("b", 2)]);
    expect(result.ok).toBe(false);
    expect(result.missingInSocket).toEqual(["b"]);
    expect(result.missingInDb).toEqual(["x"]);
  });

  it("names the fields that differ", () => {
    const result = diffSnapshots(
      [el("a", 1, { x: 1 }, 1), el("b", 2, { x: 5 }, 3), el("c", 3, { x: 1 }, 1, "note")],
      [el("a", 1, { x: 2 }, 1), el("b", 2, { x: 5 }, 4), el("c", 9, { x: 1 }, 1, "stroke")],
    );
    expect(result.different).toEqual([
      { id: "a", fields: ["data"] },
      { id: "b", fields: ["rev"] },
      { id: "c", fields: ["type", "z"] },
    ]);
    expect(result.ok).toBe(false);
  });

  it("compares nested data by value, not by identity", () => {
    const a = el("a", 1, { points: [1, 2, 3], style: { w: 2 } });
    const b = el("a", 1, { points: [1, 2, 3], style: { w: 2 } });
    expect(diffSnapshots([a], [b]).ok).toBe(true);
    expect(diffSnapshots([a], [el("a", 1, { points: [1, 2, 4], style: { w: 2 } })]).ok).toBe(false);
  });

  it("flags an element that was sent twice", () => {
    const result = diffSnapshots([el("a", 1), el("a", 1)], [el("a", 1)]);
    expect(result.duplicates).toEqual(["a"]);
    expect(result.ok).toBe(false);
  });

  it("flags a list that is not in drawing order (z, then id)", () => {
    const inOrder = [el("a", 1), el("b", 2), el("c", 2)];
    expect(diffSnapshots(inOrder, inOrder).orderMismatch).toBe(false);

    const wrongZ = [el("b", 2), el("a", 1)];
    expect(diffSnapshots(wrongZ, wrongZ).orderMismatch).toBe(true);
    const wrongTie = [el("c", 2), el("b", 2)];
    expect(diffSnapshots(wrongTie, wrongTie).orderMismatch).toBe(true);
  });
});
