import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAccessToken } from "../src/lib/api.js";
import {
  createInvite,
  joinWithCode,
  joinWithLink,
  listInvites,
  previewInvite,
  revokeInvite,
} from "../src/lib/invites.js";
import { changeMemberRole, listMembers, removeMember } from "../src/lib/members.js";

let fetchMock;

/** Make the next request succeed with this JSON body. */
const answerWith = (status, body) =>
  fetchMock.mockImplementation(
    async () => new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );

/** The URL, method and JSON body of the most recent request. */
const lastRequest = () => {
  const [url, options] = fetchMock.mock.calls.at(-1);
  return { url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined };
};

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  setAccessToken("token");
});
afterEach(() => vi.unstubAllGlobals());

describe("invite requests (owner)", () => {
  it("createInvite posts the options and returns the invite", async () => {
    answerWith(201, { invite: { id: "i1", code: "K7Q2M9XPA4" } });

    const invite = await createInvite("b1", { role: "viewer", expiresInDays: 7, maxUses: null });

    expect(invite.code).toBe("K7Q2M9XPA4");
    expect(lastRequest()).toMatchObject({
      method: "POST",
      body: { role: "viewer", expiresInDays: 7, maxUses: null },
    });
    expect(lastRequest().url).toMatch(/\/boards\/b1\/invites$/);
  });

  it("listInvites returns the list", async () => {
    answerWith(200, { invites: [{ id: "i1" }, { id: "i2" }] });
    expect(await listInvites("b1")).toHaveLength(2);
    expect(lastRequest().method).toBe("GET");
  });

  it("revokeInvite sends a DELETE for that invite", async () => {
    answerWith(204);
    await revokeInvite("b1", "i1");
    expect(lastRequest().method).toBe("DELETE");
    expect(lastRequest().url).toMatch(/\/boards\/b1\/invites\/i1$/);
  });
});

describe("invite requests (anyone)", () => {
  it("previewInvite asks about the code and returns what it offers", async () => {
    answerWith(200, { boardName: "Plan", ownerName: "Maya", role: "editor" });

    const preview = await previewInvite("K7Q2M9XPA4");

    expect(preview.boardName).toBe("Plan");
    expect(lastRequest().url).toMatch(/\/invites\/K7Q2M9XPA4$/);
  });

  it("joinWithLink posts to the code's /join", async () => {
    answerWith(200, { boardId: "b1", role: "editor" });

    expect(await joinWithLink("K7Q2M9XPA4")).toEqual({ boardId: "b1", role: "editor" });
    expect(lastRequest().method).toBe("POST");
    expect(lastRequest().url).toMatch(/\/invites\/K7Q2M9XPA4\/join$/);
  });

  it("joinWithCode sends the typed code in the body", async () => {
    answerWith(200, { boardId: "b1", role: "viewer" });

    await joinWithCode("K7Q2M9XPA4");

    expect(lastRequest().url).toMatch(/\/join$/);
    expect(lastRequest().body).toEqual({ code: "K7Q2M9XPA4" });
  });

  it("escapes the code in the URL so it cannot change the request path", async () => {
    answerWith(404, { error: { code: "INVITE_INVALID", message: "nope" } });
    await previewInvite("../boards").catch(() => {});
    expect(lastRequest().url).toMatch(/\/invites\/\.\.%2Fboards$/);
  });

  it("surfaces the server's reason when an invite cannot be used", async () => {
    answerWith(410, {
      error: { code: "INVITE_EXPIRED", message: "This invite link has expired." },
    });

    await expect(joinWithLink("K7Q2M9XPA4")).rejects.toMatchObject({
      status: 410,
      code: "INVITE_EXPIRED",
      message: "This invite link has expired.",
    });
  });
});

describe("member requests", () => {
  it("listMembers returns the people", async () => {
    answerWith(200, { members: [{ userId: "u1", displayName: "Maya", role: "owner" }] });
    expect(await listMembers("b1")).toHaveLength(1);
    expect(lastRequest().url).toMatch(/\/boards\/b1\/members$/);
  });

  it("changeMemberRole sends a PATCH with the new role", async () => {
    answerWith(200, { member: { userId: "u2", role: "viewer" } });

    const member = await changeMemberRole("b1", "u2", "viewer");

    expect(member.role).toBe("viewer");
    expect(lastRequest()).toMatchObject({ method: "PATCH", body: { role: "viewer" } });
    expect(lastRequest().url).toMatch(/\/boards\/b1\/members\/u2$/);
  });

  it("removeMember sends a DELETE", async () => {
    answerWith(204);
    await removeMember("b1", "u2");
    expect(lastRequest().method).toBe("DELETE");
    expect(lastRequest().url).toMatch(/\/boards\/b1\/members\/u2$/);
  });
});
