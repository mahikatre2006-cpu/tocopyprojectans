import { describe, expect, it } from "vitest";
import { listBoardsQuerySchema } from "../src/index.js";

const parse = (query) => listBoardsQuerySchema.safeParse(query);

describe("listBoardsQuerySchema", () => {
  it("applies the defaults to an empty query", () => {
    expect(parse({}).data).toEqual({ filter: "all", limit: 20 });
  });

  it("accepts the three filters and rejects anything else", () => {
    for (const filter of ["all", "owned", "joined"]) expect(parse({ filter }).success).toBe(true);
    expect(parse({ filter: "mine" }).success).toBe(false);
    expect(parse({ filter: ["all", "owned"] }).success).toBe(false); // ?filter=all&filter=owned
  });

  it("converts the limit from text and keeps it between 1 and 50", () => {
    expect(parse({ limit: "5" }).data.limit).toBe(5);
    expect(parse({ limit: "50" }).success).toBe(true);
    for (const limit of ["0", "-1", "51", "1000", "2.5", "abc", ""]) {
      expect(parse({ limit }).success).toBe(false);
    }
  });

  it("trims the search text and treats a blank one as 'no search'", () => {
    expect(parse({ q: "  sprint " }).data.q).toBe("sprint");
    expect(parse({ q: "   " }).data.q).toBeUndefined();
    expect(parse({ q: "" }).data.q).toBeUndefined();
  });

  it("rejects search text that is too long or is not plain text", () => {
    expect(parse({ q: "a".repeat(81) }).success).toBe(false);
    expect(parse({ q: { $ne: "" } }).success).toBe(false); // ?q[$ne]=
    expect(parse({ q: ["a", "b"] }).success).toBe(false);
  });

  it("limits the cursor's length and drops unknown query fields", () => {
    expect(parse({ cursor: "x".repeat(201) }).success).toBe(false);
    expect(parse({ cursor: "abc" }).data.cursor).toBe("abc");
    expect(parse({ role: "owner", userId: "x" }).data).toEqual({ filter: "all", limit: 20 });
  });
});
