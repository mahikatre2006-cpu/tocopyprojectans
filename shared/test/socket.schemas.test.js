import { describe, expect, it } from "vitest";
import {
  MAX_PROGRESS_NUMBERS,
  PRESENCE_COLORS,
  boardIdSchema,
  boardJoinSchema,
  cursorLeaveSchema,
  cursorMoveSchema,
  elementPreviewSchema,
  opsSubmitSchema,
  strokeProgressSchema,
} from "../src/index.js";

const boardId = "0123456789abcdef01234567";
const style = { color: "#F1F5F9", width: 4, opacity: 1 };

describe("boardIdSchema", () => {
  it("accepts 24 hexadecimal characters and lower-cases them", () => {
    expect(boardIdSchema.parse(boardId.toUpperCase())).toBe(boardId);
  });

  it.each(["", "abc", "g".repeat(24), `${boardId}0`, 12, null])("rejects %j", (value) => {
    expect(boardIdSchema.safeParse(value).success).toBe(false);
  });
});

describe("boardJoinSchema", () => {
  it("needs a board id", () => {
    expect(boardJoinSchema.safeParse({ boardId }).success).toBe(true);
    expect(boardJoinSchema.safeParse({}).success).toBe(false);
  });
});

describe("opsSubmitSchema", () => {
  const valid = { boardId, batchId: "b1", ops: [{ anything: true }] };

  it("accepts an envelope and leaves the ops for the server to check one by one", () => {
    expect(opsSubmitSchema.parse(valid).ops).toEqual([{ anything: true }]);
  });

  it("rejects an empty batch, a missing batch id and an overlong one", () => {
    expect(opsSubmitSchema.safeParse({ ...valid, ops: [] }).success).toBe(false);
    expect(opsSubmitSchema.safeParse({ ...valid, batchId: "" }).success).toBe(false);
    expect(opsSubmitSchema.safeParse({ ...valid, batchId: "x".repeat(65) }).success).toBe(false);
    expect(opsSubmitSchema.safeParse({ ...valid, ops: "nope" }).success).toBe(false);
  });
});

describe("strokeProgressSchema", () => {
  const valid = { boardId, id: "stroke_0001", style, pts: [0, 0, 1, 1], seq: 0 };

  it("accepts a progress message with the optional flags", () => {
    expect(strokeProgressSchema.safeParse(valid).success).toBe(true);
    expect(strokeProgressSchema.safeParse({ ...valid, start: true, end: true }).success).toBe(true);
    expect(strokeProgressSchema.safeParse({ ...valid, cancel: true }).success).toBe(true);
  });

  it("rejects an odd number of coordinates, too many points and wild numbers", () => {
    expect(strokeProgressSchema.safeParse({ ...valid, pts: [1, 2, 3] }).success).toBe(false);
    const tooMany = Array.from({ length: MAX_PROGRESS_NUMBERS + 2 }, () => 1);
    expect(strokeProgressSchema.safeParse({ ...valid, pts: tooMany }).success).toBe(false);
    expect(strokeProgressSchema.safeParse({ ...valid, pts: [0, 1e9] }).success).toBe(false);
    expect(strokeProgressSchema.safeParse({ ...valid, pts: [0, Infinity] }).success).toBe(false);
  });

  it("rejects a bad id, colour or width", () => {
    expect(strokeProgressSchema.safeParse({ ...valid, id: "x" }).success).toBe(false);
    expect(
      strokeProgressSchema.safeParse({ ...valid, style: { ...style, color: "red" } }).success,
    ).toBe(false);
    expect(
      strokeProgressSchema.safeParse({ ...valid, style: { ...style, width: 500 } }).success,
    ).toBe(false);
  });
});

describe("elementPreviewSchema", () => {
  const valid = { boardId, id: "element_001", kind: "patch", patch: { x: 5, y: 6 } };

  it("accepts a patch preview and an editing marker", () => {
    expect(elementPreviewSchema.safeParse(valid).success).toBe(true);
    expect(
      elementPreviewSchema.safeParse({ boardId, id: "element_001", kind: "editing" }).success,
    ).toBe(true);
  });

  it("rejects an unknown kind and a patch with bad values", () => {
    expect(elementPreviewSchema.safeParse({ ...valid, kind: "other" }).success).toBe(false);
    expect(elementPreviewSchema.safeParse({ ...valid, patch: { x: "far" } }).success).toBe(false);
    expect(elementPreviewSchema.safeParse({ ...valid, patch: {} }).success).toBe(false);
  });
});

describe("presence colours", () => {
  it("are twelve different hex colours", () => {
    expect(PRESENCE_COLORS).toHaveLength(12);
    expect(new Set(PRESENCE_COLORS).size).toBe(12);
    expect(PRESENCE_COLORS.every((color) => /^#[0-9A-F]{6}$/i.test(color))).toBe(true);
  });
});

describe("cursor schemas", () => {
  it("accept a position on the board", () => {
    expect(cursorMoveSchema.safeParse({ boardId, x: 120.5, y: -40 }).success).toBe(true);
    expect(cursorMoveSchema.safeParse({ boardId, x: 50000, y: -50000 }).success).toBe(true);
    expect(cursorLeaveSchema.safeParse({ boardId }).success).toBe(true);
  });

  it.each([
    { x: "1", y: 1 },
    { x: 1 },
    { x: 50001, y: 0 },
    { x: 0, y: -1e9 },
    { x: Infinity, y: 0 },
    { x: NaN, y: 0 },
  ])("reject %j", (position) => {
    expect(cursorMoveSchema.safeParse({ boardId, ...position }).success).toBe(false);
  });

  it("need a valid board id", () => {
    expect(cursorMoveSchema.safeParse({ boardId: "nope", x: 1, y: 1 }).success).toBe(false);
    expect(cursorLeaveSchema.safeParse({}).success).toBe(false);
  });
});
