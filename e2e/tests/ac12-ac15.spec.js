// AC-12 protected calls are refused, AC-13 acknowledged work survives a dropped connection,
// AC-14 a server restart loses and duplicates nothing, AC-15 role changes work without a reload.
import { expect, test } from "@playwright/test";
import { io as connect } from "socket.io-client";
import { EVENTS } from "@boardly/shared";
import { API_PORT, API_URL } from "../constants.js";
import {
  apiAs,
  closeDb,
  dragOnCanvas,
  expectStoredCount,
  joinWith,
  newUser,
  outlineItems,
  ownerAndEditor,
  pageOnBoard,
  pickTool,
  storedElements,
} from "../helpers.js";
import { killServer, startServer } from "../server-control.js";

test.afterAll(closeDb);

const stroke = (page, y) =>
  dragOnCanvas(page, [
    [100, y],
    [200, y - 20],
    [300, y],
  ]);

test("AC-12: protected calls without a login, or with too little access, are refused and change nothing", async ({
  request,
}) => {
  const owner = await newUser(request, "Olive");
  const viewer = await newUser(request, "Vic");
  const stranger = await newUser(request, "Sam");
  const api = apiAs(request, owner);
  const board = await api.createBoard("AC-12 board");
  await joinWith(request, viewer, await api.createInvite(board.id, "viewer"));

  // No token, and a made-up token.
  for (const headers of [{}, { Authorization: "Bearer not-a-real-token" }]) {
    for (const path of [
      "/boards",
      `/boards/${board.id}`,
      `/boards/${board.id}/members`,
      "/users/me",
    ]) {
      const res = await request.get(`${API_URL}${path}`, { headers });
      expect(res.status(), path).toBe(401);
    }
  }
  // Someone who is not on the board does not even learn that it exists.
  const asStranger = apiAs(request, stranger);
  expect((await asStranger.call("GET", `/boards/${board.id}`)).status).toBe(404);
  expect((await asStranger.call("PATCH", `/boards/${board.id}`, { name: "Mine now" })).status).toBe(
    404,
  );
  // A viewer is refused everything an owner may do.
  const asViewer = apiAs(request, viewer);
  expect((await asViewer.call("PATCH", `/boards/${board.id}`, { name: "Renamed" })).status).toBe(
    403,
  );
  expect((await asViewer.call("DELETE", `/boards/${board.id}`)).status).toBe(403);
  expect(
    (
      await asViewer.call("POST", `/boards/${board.id}/invites`, {
        role: "editor",
        expiresInDays: 7,
        maxUses: null,
      })
    ).status,
  ).toBe(403);

  // The same on the live connection: no token cannot connect, a stranger cannot join.
  const anonymous = connect(`http://localhost:${API_PORT}`, {
    transports: ["websocket"],
    reconnection: false,
  });
  const error = await new Promise((resolve) => anonymous.on("connect_error", resolve));
  expect(error.message).toBeTruthy();
  anonymous.close();
  const socket = connect(`http://localhost:${API_PORT}`, {
    transports: ["websocket"],
    auth: { token: stranger.token },
  });
  await new Promise((resolve) => socket.on("connect", resolve));
  expect((await socket.emitWithAck(EVENTS.BOARD_JOIN, { boardId: board.id })).ok).toBe(false);
  socket.close();

  // Nothing changed.
  const after = await api.call("GET", `/boards/${board.id}`);
  expect(after.status).toBe(200);
  expect(after.body.board.name).toBe("AC-12 board");
  expect(await storedElements(board.id)).toHaveLength(0);
});

test("AC-13: work B saw acknowledged stays for everyone after B's connection dies, and is there when B returns", async ({
  browser,
  request,
}) => {
  const { editor, board, ownerPage: a, editorPage: b } = await ownerAndEditor(browser, request);

  await pickTool(b, "Pen");
  await stroke(b, 150);
  await expect(b.getByText("All changes saved")).toBeVisible(); // the server has acknowledged it
  await expectStoredCount(board.id, 1);
  await expect(await outlineItems(a)).toHaveCount(1);

  // B's connection drops abruptly: the network goes away, then the window is gone.
  await b.context().setOffline(true);
  await b.context().close();

  await expect(await outlineItems(a)).toHaveCount(1); // still there for A
  expect(await storedElements(board.id)).toHaveLength(1); // and in the database

  // B comes back and finds it.
  const again = await pageOnBoard(browser, editor, board.id);
  await expect(await outlineItems(again)).toHaveCount(1);
});

test("AC-14: after a server restart both people reconnect by themselves, with nothing missing or doubled", async ({
  browser,
  request,
}) => {
  const { board, ownerPage: a, editorPage: b } = await ownerAndEditor(browser, request);
  await a.evaluate(() => (window.__sameWindow = true)); // proves A is never reloaded

  await pickTool(a, "Pen");
  await stroke(a, 120);
  await expectStoredCount(board.id, 1);
  await expect(await outlineItems(b)).toHaveCount(1);

  killServer(); // no warning, like a crash
  await expect(a.getByText(/Reconnecting|offline/i).first()).toBeVisible({ timeout: 20_000 });
  await stroke(a, 200); // drawn while the server is down: kept in A's queue
  await stroke(a, 280);

  await startServer();
  await expect(a.getByText("All changes saved")).toBeVisible({ timeout: 40_000 });

  // Exactly three, once each, in the database and on both screens; A was never reloaded.
  await expectStoredCount(board.id, 3);
  const ids = (await storedElements(board.id)).map((e) => e.id);
  expect(new Set(ids).size).toBe(3);
  await expect(await outlineItems(a)).toHaveCount(3);
  await expect(await outlineItems(b)).toHaveCount(3);
  expect(await a.evaluate(() => window.__sameWindow)).toBe(true);
});

test("AC-15: the owner changes a viewer to an editor and back while connected, with no reload", async ({
  browser,
  request,
}) => {
  const owner = await newUser(request, "Olive");
  const viewer = await newUser(request, "Vic");
  const api = apiAs(request, owner);
  const board = await api.createBoard("AC-15 board");
  await joinWith(request, viewer, await api.createInvite(board.id, "viewer"));
  const o = await pageOnBoard(browser, owner, board.id);
  const v = await pageOnBoard(browser, viewer, board.id);
  await v.evaluate(() => (window.__sameWindow = true));

  const pen = v.getByRole("toolbar").getByRole("button", { name: /^Pen/ });
  await expect(v.getByText("Your role: Viewer (view only)")).toBeVisible();
  await expect(pen).toBeDisabled();

  await o.getByRole("button", { name: /People - show everyone/ }).click();
  await o.getByRole("button", { name: "Make editor" }).click();
  await expect(v.getByText("Your role: Editor")).toBeVisible();
  await expect(pen).toBeEnabled();
  await pickTool(v, "Pen"); // and the new power really works
  await stroke(v, 150);
  await expectStoredCount(board.id, 1);

  await o.getByRole("button", { name: "Make viewer" }).click();
  await expect(v.getByText("Your role: Viewer (view only)")).toBeVisible();
  await expect(pen).toBeDisabled();
  expect(await v.evaluate(() => window.__sameWindow)).toBe(true);
});
