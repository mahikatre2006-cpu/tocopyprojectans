// AC-05 (a board is restored after the browser is closed) and
// AC-06 (a viewer cannot change anything, in the interface or with forged messages).
import { expect, test } from "@playwright/test";
import { io as connect } from "socket.io-client";
import { EVENTS } from "@boardly/shared";
import {
  addNote,
  apiAs,
  canvasOf,
  closeDb,
  dragOnCanvas,
  drawStroke,
  expectStoredCount,
  joinWith,
  newUser,
  openBoard,
  outlineItems,
  pageOnBoard,
  pickTool,
  signIn,
  storedElements,
} from "../helpers.js";
import { API_PORT } from "../constants.js";

test.afterAll(closeDb);

/** What is stored for a board, reduced to what a person would call "the same". */
async function snapshotOf(boardId) {
  return (await storedElements(boardId)).map((e) => ({
    id: e.id,
    type: e.type,
    z: e.z,
    data: e.data,
  }));
}

test("AC-05: after closing the browser completely, the board opens from the dashboard as it was", async ({
  browser,
  request,
}) => {
  const owner = await newUser(request, "Olga");
  const board = await apiAs(request, owner).createBoard("AC-05 board");

  const firstContext = await browser.newContext();
  const first = await firstContext.newPage();
  await signIn(first, owner);
  await openBoard(first, board.id);
  await drawStroke(first, [100, 120], [300, 180]);
  await pickTool(first, "Rectangle");
  await dragOnCanvas(first, [
    [150, 250],
    [280, 330],
  ]);
  await addNote(first, [400, 200], "Remember me");
  await expectStoredCount(board.id, 3);

  const listBefore = await (await outlineItems(first)).allTextContents();
  expect(listBefore).toHaveLength(3);
  const storedBefore = await snapshotOf(board.id);
  await firstContext.close(); // the browser is gone

  // A brand new browser: sign in, open the board from the dashboard.
  const second = await (await browser.newContext()).newPage();
  await signIn(second, owner);
  await second.getByRole("link", { name: "AC-05 board", exact: true }).first().click();
  await expect(canvasOf(second)).toBeVisible();
  await expect(await outlineItems(second)).toHaveCount(3);
  expect(await (await outlineItems(second)).allTextContents()).toEqual(listBefore);
  expect(await snapshotOf(board.id)).toEqual(storedBefore);
});

test("AC-06: a viewer's tools, shortcuts and forged messages change nothing", async ({
  browser,
  request,
}) => {
  const owner = await newUser(request, "Olive");
  const viewer = await newUser(request, "Vic");
  const api = apiAs(request, owner);
  const board = await api.createBoard("AC-06 board");
  await joinWith(request, viewer, await api.createInvite(board.id, "viewer"));
  const o = await pageOnBoard(browser, owner, board.id);
  const v = await pageOnBoard(browser, viewer, board.id);

  // Every editing tool is disabled, only the Hand works.
  const toolbar = v.getByRole("toolbar");
  for (const name of ["Pen", "Rectangle", "Ellipse", "Line", "Arrow", "Text", "Note", "Eraser"]) {
    await expect(toolbar.getByRole("button", { name: new RegExp(`^${name}\\b`) })).toBeDisabled();
  }
  await expect(toolbar.getByRole("button", { name: /^Hand/ })).toBeEnabled();

  // Shortcuts and dragging on the board do nothing.
  await canvasOf(v).focus();
  for (const key of ["p", "r", "e", "n", "t"]) await v.keyboard.press(key);
  await expect(toolbar.getByRole("button", { name: /^Hand/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dragOnCanvas(v, [
    [100, 100],
    [250, 200],
  ]);

  // A forged message sent straight to the server is refused with FORBIDDEN.
  const socket = connect(`http://localhost:${API_PORT}`, {
    transports: ["websocket"],
    auth: { token: viewer.token },
  });
  await new Promise((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });
  const joined = await socket.emitWithAck(EVENTS.BOARD_JOIN, { boardId: board.id });
  expect(joined.ok).toBe(true);
  const reply = await socket.emitWithAck(EVENTS.OPS_SUBMIT, {
    boardId: board.id,
    batchId: "forged1",
    ops: [
      {
        opId: "op_forged1",
        kind: "create",
        id: "forged_note_1",
        type: "note",
        z: 1,
        data: { x: 10, y: 10, w: 200, h: 200, text: "hacked", color: "#A8EFCF", fontSize: 18 },
      },
    ],
  });
  socket.close();
  expect(reply.results[0]).toMatchObject({ status: "rejected", reason: "FORBIDDEN" });

  // Nothing changed anywhere: both canvases and the database are still empty.
  await expect(await outlineItems(o)).toHaveCount(0);
  await expect(await outlineItems(v)).toHaveCount(0);
  expect(await storedElements(board.id)).toHaveLength(0);
});
