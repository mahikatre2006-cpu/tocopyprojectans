// Route-level tests for invites and members, using fakes (no database).
// They check WHO may call each route and how input is handled.
// The real database behaviour is covered by invites.int.test.js.
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { AppError } from "../src/utils/errors.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { HIGH_LIMITS, testEnv, testLogger } from "./helpers.js";

const BOARD_ID = "665f1c2e9b1d8a0012345678";
const USER_ID = "665f1c2e9b1d8a00aaaaaaaa";
const OTHER_ID = "665f1c2e9b1d8a00bbbbbbbb";
const INVITE_ID = "665f1c2e9b1d8a00cccccccc";
const CODE = "K7Q2M9XPA4";

function fakeInviteService(overrides = {}) {
  return {
    createInvite: vi.fn(async (boardId, userId, options) => ({
      id: INVITE_ID,
      code: CODE,
      ...options,
    })),
    listInvites: vi.fn(async () => [{ id: INVITE_ID, code: CODE, status: "active" }]),
    revokeInvite: vi.fn(async () => {}),
    previewInvite: vi.fn(async () => ({
      boardName: "Sprint planning",
      ownerName: "Maya",
      role: "editor",
    })),
    redeemInvite: vi.fn(async () => ({ boardId: BOARD_ID, role: "editor" })),
    ...overrides,
  };
}

function fakeMemberService(overrides = {}) {
  return {
    listMembers: vi.fn(async () => [{ userId: USER_ID, displayName: "Maya", role: "owner" }]),
    changeRole: vi.fn(async (boardId, userId, role) => ({ userId, displayName: "Sam", role })),
    removeMember: vi.fn(async () => {}),
    ...overrides,
  };
}

/** Build the app with a pretend membership table: { "<boardId>": "owner" | "editor" | "viewer" }. */
function build({
  roles = {},
  inviteService = fakeInviteService(),
  memberService = fakeMemberService(),
  db = "up",
  limits = HIGH_LIMITS,
} = {}) {
  const env = testEnv();
  const app = createApp({
    env,
    logger: testLogger(env),
    getDbStatus: () => db,
    inviteService,
    memberService,
    findMembership: async (boardId) =>
      roles[boardId] ? { _id: "m1", boardId, userId: USER_ID, role: roles[boardId] } : null,
    limits,
    authService: {},
  });
  const auth = {
    Authorization: `Bearer ${signAccessToken({ _id: USER_ID, displayName: "Maya" }, env)}`,
  };
  return { app, auth, inviteService, memberService };
}

describe("owner-only invite management", () => {
  const owner = { [BOARD_ID]: "owner" };

  it("lets the owner create an invite, applying the defaults (7 days, unlimited)", async () => {
    const { app, auth, inviteService } = build({ roles: owner });
    const res = await request(app)
      .post(`/api/boards/${BOARD_ID}/invites`)
      .set(auth)
      .send({ role: "viewer" });

    expect(res.status).toBe(201);
    expect(res.body.invite.code).toBe(CODE);
    expect(inviteService.createInvite).toHaveBeenCalledWith(BOARD_ID, USER_ID, {
      role: "viewer",
      expiresInDays: 7,
      maxUses: null,
    });
  });

  it("passes expiry and max uses through, including 'never expires'", async () => {
    const { app, auth, inviteService } = build({ roles: owner });
    await request(app)
      .post(`/api/boards/${BOARD_ID}/invites`)
      .set(auth)
      .send({ role: "editor", expiresInDays: null, maxUses: 25 });

    expect(inviteService.createInvite.mock.calls[0][2]).toEqual({
      role: "editor",
      expiresInDays: null,
      maxUses: 25,
    });
  });

  it.each([
    ["owner role", { role: "owner" }],
    ["missing role", {}],
    ["odd expiry", { role: "viewer", expiresInDays: 365 }],
    ["zero uses", { role: "viewer", maxUses: 0 }],
    ["fractional uses", { role: "viewer", maxUses: 1.5 }],
    ["too many uses", { role: "viewer", maxUses: 5000 }],
  ])("rejects an invalid invite request: %s", async (name, body) => {
    const { app, auth, inviteService } = build({ roles: owner });
    const res = await request(app).post(`/api/boards/${BOARD_ID}/invites`).set(auth).send(body);

    expect(res.status).toBe(400);
    expect(inviteService.createInvite).not.toHaveBeenCalled();
  });

  it.each(["editor", "viewer"])("refuses a %s with 403 on every invite route", async (role) => {
    const { app, auth, inviteService } = build({ roles: { [BOARD_ID]: role } });

    const create = await request(app)
      .post(`/api/boards/${BOARD_ID}/invites`)
      .set(auth)
      .send({ role: "viewer" });
    const list = await request(app).get(`/api/boards/${BOARD_ID}/invites`).set(auth);
    const revoke = await request(app)
      .delete(`/api/boards/${BOARD_ID}/invites/${INVITE_ID}`)
      .set(auth);

    expect([create.status, list.status, revoke.status]).toEqual([403, 403, 403]);
    expect(inviteService.createInvite).not.toHaveBeenCalled();
    expect(inviteService.listInvites).not.toHaveBeenCalled();
    expect(inviteService.revokeInvite).not.toHaveBeenCalled();
  });

  it("answers a stranger with 404 on every invite route", async () => {
    const { app, auth } = build({ roles: {} });

    const create = await request(app)
      .post(`/api/boards/${BOARD_ID}/invites`)
      .set(auth)
      .send({ role: "viewer" });
    const list = await request(app).get(`/api/boards/${BOARD_ID}/invites`).set(auth);
    const revoke = await request(app)
      .delete(`/api/boards/${BOARD_ID}/invites/${INVITE_ID}`)
      .set(auth);

    expect([create.status, list.status, revoke.status]).toEqual([404, 404, 404]);
  });

  it("lets the owner list and revoke", async () => {
    const { app, auth, inviteService } = build({ roles: owner });

    const list = await request(app).get(`/api/boards/${BOARD_ID}/invites`).set(auth);
    const revoke = await request(app)
      .delete(`/api/boards/${BOARD_ID}/invites/${INVITE_ID}`)
      .set(auth);

    expect(list.status).toBe(200);
    expect(list.body.invites).toHaveLength(1);
    expect(revoke.status).toBe(204);
    expect(inviteService.revokeInvite).toHaveBeenCalledWith(BOARD_ID, INVITE_ID);
  });

  it("requires a signed-in user", async () => {
    const { app } = build({ roles: owner });
    expect(
      (await request(app).post(`/api/boards/${BOARD_ID}/invites`).send({ role: "viewer" })).status,
    ).toBe(401);
    expect((await request(app).get(`/api/boards/${BOARD_ID}/invites`)).status).toBe(401);
  });
});

describe("members", () => {
  it.each(["owner", "editor", "viewer"])("lets a %s see who is on the board", async (role) => {
    const { app, auth } = build({ roles: { [BOARD_ID]: role } });
    const res = await request(app).get(`/api/boards/${BOARD_ID}/members`).set(auth);

    expect(res.status).toBe(200);
    expect(res.body.members[0]).toEqual({ userId: USER_ID, displayName: "Maya", role: "owner" });
  });

  it("answers a stranger with 404", async () => {
    const { app, auth } = build({ roles: {} });
    expect((await request(app).get(`/api/boards/${BOARD_ID}/members`).set(auth)).status).toBe(404);
  });

  it("lets the owner change a role", async () => {
    const { app, auth, memberService } = build({ roles: { [BOARD_ID]: "owner" } });
    const res = await request(app)
      .patch(`/api/boards/${BOARD_ID}/members/${OTHER_ID}`)
      .set(auth)
      .send({ role: "editor" });

    expect(res.status).toBe(200);
    expect(res.body.member.role).toBe("editor");
    expect(memberService.changeRole).toHaveBeenCalledWith(BOARD_ID, OTHER_ID, "editor");
  });

  it("rejects 'owner' (or anything else) as a new role", async () => {
    const { app, auth, memberService } = build({ roles: { [BOARD_ID]: "owner" } });
    for (const role of ["owner", "admin", undefined]) {
      const res = await request(app)
        .patch(`/api/boards/${BOARD_ID}/members/${OTHER_ID}`)
        .set(auth)
        .send({ role });
      expect(res.status).toBe(400);
    }
    expect(memberService.changeRole).not.toHaveBeenCalled();
  });

  it("lets the owner remove a member", async () => {
    const { app, auth, memberService } = build({ roles: { [BOARD_ID]: "owner" } });
    const res = await request(app).delete(`/api/boards/${BOARD_ID}/members/${OTHER_ID}`).set(auth);

    expect(res.status).toBe(204);
    expect(memberService.removeMember).toHaveBeenCalledWith(BOARD_ID, OTHER_ID);
  });

  it.each(["editor", "viewer"])(
    "refuses a %s who tries to change roles or remove people",
    async (role) => {
      const { app, auth, memberService } = build({ roles: { [BOARD_ID]: role } });

      const change = await request(app)
        .patch(`/api/boards/${BOARD_ID}/members/${OTHER_ID}`)
        .set(auth)
        .send({ role: "editor" });
      const remove = await request(app)
        .delete(`/api/boards/${BOARD_ID}/members/${OTHER_ID}`)
        .set(auth);

      expect([change.status, remove.status]).toEqual([403, 403]);
      expect(memberService.changeRole).not.toHaveBeenCalled();
      expect(memberService.removeMember).not.toHaveBeenCalled();
    },
  );

  it("passes the service's 'owner is fixed' refusal through as 400", async () => {
    const memberService = fakeMemberService({
      removeMember: vi.fn(async () => {
        throw new AppError(
          400,
          "CANNOT_MODIFY_OWNER",
          "The owner's role cannot be changed or removed.",
        );
      }),
    });
    const { app, auth } = build({ roles: { [BOARD_ID]: "owner" }, memberService });
    const res = await request(app).delete(`/api/boards/${BOARD_ID}/members/${USER_ID}`).set(auth);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("CANNOT_MODIFY_OWNER");
  });
});

describe("previewing and using an invite", () => {
  it("previews an invite for any signed-in user (no board membership needed)", async () => {
    const { app, auth, inviteService } = build({ roles: {} });
    const res = await request(app).get(`/api/invites/${CODE}`).set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ boardName: "Sprint planning", ownerName: "Maya", role: "editor" });
    expect(inviteService.previewInvite).toHaveBeenCalledWith(USER_ID, CODE);
  });

  it("joins through an invite link", async () => {
    const { app, auth, inviteService } = build({ roles: {} });
    const res = await request(app).post(`/api/invites/${CODE}/join`).set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ boardId: BOARD_ID, role: "editor" });
    expect(inviteService.redeemInvite).toHaveBeenCalledWith(USER_ID, CODE);
  });

  it("joins by a typed room code, cleaning it up first", async () => {
    const { app, auth, inviteService } = build({ roles: {} });
    const res = await request(app).post("/api/join").set(auth).send({ code: " k7q2m-9xpa4 " });

    expect(res.status).toBe(200);
    expect(inviteService.redeemInvite).toHaveBeenCalledWith(USER_ID, CODE);
  });

  it("rejects a malformed typed code with a field error, without using the service", async () => {
    const { app, auth, inviteService } = build({ roles: {} });
    for (const body of [{}, { code: "short" }, { code: "K7Q2M9XPA0" }, { code: { $ne: "" } }]) {
      const res = await request(app).post("/api/join").set(auth).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].path).toBe("code");
    }
    expect(inviteService.redeemInvite).not.toHaveBeenCalled();
  });

  it.each([
    ["GET", `/api/invites/${CODE}`],
    ["POST", `/api/invites/${CODE}/join`],
    ["POST", "/api/join"],
  ])("%s %s requires a signed-in user", async (method, url) => {
    const { app, inviteService } = build();
    const res = await request(app)[method.toLowerCase()](url).send({ code: CODE });

    expect(res.status).toBe(401);
    expect(inviteService.previewInvite).not.toHaveBeenCalled();
    expect(inviteService.redeemInvite).not.toHaveBeenCalled();
  });

  it("passes the service's invite errors through with their status and code", async () => {
    const cases = [
      [404, "INVITE_INVALID"],
      [410, "INVITE_EXPIRED"],
      [410, "INVITE_REVOKED"],
      [410, "INVITE_EXHAUSTED"],
      [422, "BOARD_FULL"],
    ];
    for (const [status, code] of cases) {
      const inviteService = fakeInviteService({
        redeemInvite: vi.fn(async () => {
          throw new AppError(status, code, "nope");
        }),
      });
      const { app, auth } = build({ inviteService });
      const res = await request(app).post(`/api/invites/${CODE}/join`).set(auth);

      expect(res.status).toBe(status);
      expect(res.body.error.code).toBe(code);
    }
  });

  it("rate limits previews and joins together, per user (anti brute-force)", async () => {
    const limits = { ...HIGH_LIMITS, join: { windowMs: 60_000, limit: 3 } };
    const { app, auth } = build({ limits });

    expect((await request(app).get(`/api/invites/${CODE}`).set(auth)).status).toBe(200);
    expect((await request(app).post(`/api/invites/${CODE}/join`).set(auth)).status).toBe(200);
    expect((await request(app).post("/api/join").set(auth).send({ code: CODE })).status).toBe(200);

    const blocked = await request(app).get(`/api/invites/${CODE}`).set(auth);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
  });

  it("answers 503 when the database is down", async () => {
    const { app, auth } = build({ db: "down" });
    const res = await request(app).get(`/api/invites/${CODE}`).set(auth);
    expect(res.status).toBe(503);
  });
});
