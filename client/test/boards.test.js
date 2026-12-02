import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAccessToken } from "../src/lib/api.js";
import {
  createBoard,
  deleteBoard,
  fetchBoard,
  leaveBoard,
  renameBoard,
} from "../src/lib/boards.js";

let fetchMock;

/** Make the next request succeed with this JSON body. */
const answerWith = (status, body) =>
  fetchMock.mockImplementation(
    async () => new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );

/** The URL and options of the most recent request. */
const lastRequest = () => {
  const [url, options] = fetchMock.mock.calls.at(-1);
  return { url, options, body: options.body ? JSON.parse(options.body) : undefined };
};

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  setAccessToken("token");
});
afterEach(() => vi.unstubAllGlobals());

describe("board requests", () => {
  it("createBoard sends the name and returns the board", async () => {
    answerWith(201, { board: { id: "b1", name: "Plan" } });

    const board = await createBoard("Plan");

    expect(board).toEqual({ id: "b1", name: "Plan" });
    expect(lastRequest().url).toMatch(/\/boards$/);
    expect(lastRequest().options.method).toBe("POST");
    expect(lastRequest().body).toEqual({ name: "Plan" });
  });

  it("createBoard leaves the name out when it is blank, so the server picks the default", async () => {
    answerWith(201, { board: { id: "b1" } });
    await createBoard("   ");
    expect(lastRequest().body).toEqual({});
  });

  it("fetchBoard asks for the right URL and returns the board", async () => {
    answerWith(200, { board: { id: "b1", role: "viewer" } });

    const board = await fetchBoard("b1");

    expect(board.role).toBe("viewer");
    expect(lastRequest().url).toMatch(/\/boards\/b1$/);
    expect(lastRequest().options.method).toBe("GET");
  });

  it("escapes the board id in the URL so it cannot change the request path", async () => {
    answerWith(404, { error: { code: "NOT_FOUND", message: "Board not found." } });
    await fetchBoard("../users/me").catch(() => {});
    expect(lastRequest().url).toMatch(/\/boards\/\.\.%2Fusers%2Fme$/);
  });

  it("renameBoard sends a PATCH with the new name", async () => {
    answerWith(200, { board: { id: "b1", name: "Retro" } });

    const board = await renameBoard("b1", "Retro");

    expect(board.name).toBe("Retro");
    expect(lastRequest().options.method).toBe("PATCH");
    expect(lastRequest().body).toEqual({ name: "Retro" });
  });

  it("deleteBoard sends a DELETE", async () => {
    answerWith(204);
    await deleteBoard("b1");
    expect(lastRequest().url).toMatch(/\/boards\/b1$/);
    expect(lastRequest().options.method).toBe("DELETE");
  });

  it("leaveBoard sends a POST to /leave", async () => {
    answerWith(204);
    await leaveBoard("b1");
    expect(lastRequest().url).toMatch(/\/boards\/b1\/leave$/);
    expect(lastRequest().options.method).toBe("POST");
  });

  it("passes server errors through as ApiError (e.g. the owner cannot leave)", async () => {
    answerWith(400, { error: { code: "OWNER_CANNOT_LEAVE", message: "The owner cannot leave." } });
    await expect(leaveBoard("b1")).rejects.toMatchObject({
      status: 400,
      code: "OWNER_CANNOT_LEAVE",
    });
  });
});
