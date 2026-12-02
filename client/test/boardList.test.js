import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAccessToken } from "../src/lib/api.js";
import { appendUnique, listBoards } from "../src/lib/boards.js";

let fetchMock;
const lastUrl = () => fetchMock.mock.calls.at(-1)[0];

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [], nextCursor: null })));
  vi.stubGlobal("fetch", fetchMock);
  setAccessToken("token");
});
afterEach(() => vi.unstubAllGlobals());

describe("listBoards", () => {
  it("asks for the plain list when no options are given", async () => {
    await listBoards();
    expect(lastUrl()).toMatch(/\/boards$/);
  });

  it("puts only the options that matter in the query string", async () => {
    await listBoards({ filter: "owned", q: "  sprint plan ", cursor: "abc", limit: 10 });
    const params = new URL(lastUrl()).searchParams;

    expect(params.get("filter")).toBe("owned");
    expect(params.get("q")).toBe("sprint plan");
    expect(params.get("cursor")).toBe("abc");
    expect(params.get("limit")).toBe("10");
  });

  it("leaves out the default tab, a blank search and a missing cursor", async () => {
    await listBoards({ filter: "all", q: "   ", cursor: "" });
    expect(lastUrl()).toMatch(/\/boards$/);
  });

  it("escapes search text so it cannot add extra query parameters", async () => {
    await listBoards({ q: "a&filter=owned" });
    const params = new URL(lastUrl()).searchParams;

    expect(params.get("q")).toBe("a&filter=owned");
    expect(params.has("filter")).toBe(false);
  });

  it("returns the page the server sent", async () => {
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ items: [{ id: "b1" }], nextCursor: "next" })),
    );
    expect(await listBoards()).toEqual({ items: [{ id: "b1" }], nextCursor: "next" });
  });
});

describe("appendUnique", () => {
  it("adds the next page below the boards already shown", () => {
    expect(appendUnique([{ id: "a" }], [{ id: "b" }, { id: "c" }]).map((b) => b.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("never lists the same board twice", () => {
    const result = appendUnique([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]);
    expect(result.map((b) => b.id)).toEqual(["a", "b", "c"]);
  });
});
