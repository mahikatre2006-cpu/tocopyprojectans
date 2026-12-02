// AC-01 (invite link and room code admit people at the right level) and
// AC-02 (a stroke appears on the other person's canvas without a reload).
import { expect, test } from "@playwright/test";
import {
  apiAs,
  canvasOf,
  closeDb,
  drawStroke,
  expectStoredCount,
  newUser,
  openBoard,
  outlineItems,
  signIn,
} from "../helpers.js";

test.afterAll(closeDb);

test("AC-01: an editor link and a viewer link admit people at the assigned level", async ({
  browser,
  request,
}) => {
  const [owner, bea, vic] = [
    await newUser(request, "Olive"),
    await newUser(request, "Bea"),
    await newUser(request, "Vic"),
  ];
  const board = await apiAs(request, owner).createBoard("AC-01 board");

  // The owner makes the two links in the Share window, like a real owner would.
  const ownerPage = await (await browser.newContext()).newPage();
  await signIn(ownerPage, owner);
  await openBoard(ownerPage, board.id);
  await ownerPage.getByRole("button", { name: "Share" }).click();
  await ownerPage.getByLabel("Role").selectOption("editor");
  await ownerPage.getByRole("button", { name: "Create invite" }).click();
  await ownerPage.getByLabel("Role").selectOption("viewer");
  await ownerPage.getByRole("button", { name: "Create invite" }).click();
  await expect(ownerPage.getByText("Link:")).toHaveCount(2);
  const invites = await apiAs(request, owner).call("GET", `/boards/${board.id}/invites`);
  const byRole = Object.fromEntries(invites.body.invites.map((i) => [i.role, i]));

  // Bea opens the editor link: admitted as an editor, with working tools.
  const beaPage = await (await browser.newContext()).newPage();
  await signIn(beaPage, bea);
  await beaPage.goto(`/join/${byRole.editor.code}`);
  await expect(beaPage.getByRole("button", { name: "Join board" })).toBeVisible();
  await beaPage.getByRole("button", { name: "Join board" }).click();
  await expect(beaPage.getByText("Your role: Editor")).toBeVisible();
  await expect(beaPage.getByRole("toolbar").getByRole("button", { name: /^Pen/ })).toBeEnabled();

  // Vic opens the viewer link: admitted as a viewer, drawing tools are disabled.
  const vicPage = await (await browser.newContext()).newPage();
  await signIn(vicPage, vic);
  await vicPage.goto(`/join/${byRole.viewer.code}`);
  await vicPage.getByRole("button", { name: "Join board" }).click();
  await expect(vicPage.getByText("Your role: Viewer (view only)")).toBeVisible();
  await expect(vicPage.getByRole("toolbar").getByRole("button", { name: /^Pen/ })).toBeDisabled();

  // A made-up code shows an error and admits nobody.
  await beaPage.goto("/join/ZZZZZZZZZZ");
  await expect(beaPage.getByRole("heading", { name: "This invite cannot be used" })).toBeVisible();
  await expect(beaPage.getByRole("alert")).toContainText("This invite link is not valid");
  await expect(beaPage.getByRole("button", { name: "Join board" })).toHaveCount(0);
});

test("AC-02: a stroke drawn by one person appears for the other without a reload", async ({
  browser,
  request,
}) => {
  const [alice, bob] = [await newUser(request, "Alice"), await newUser(request, "Bob")];
  const api = apiAs(request, alice);
  const board = await api.createBoard("AC-02 board");
  const invite = await api.createInvite(board.id, "editor");
  await apiAs(request, bob).call("POST", `/invites/${invite.code}/join`);

  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await signIn(a, alice);
  await signIn(b, bob);
  await openBoard(a, board.id);
  await openBoard(b, board.id);
  await expect(canvasOf(b)).toBeVisible();

  await drawStroke(a, [120, 150], [320, 220]);

  // B sees it appear by itself (no reload); both lists and the database agree.
  await expect(await outlineItems(b)).toHaveCount(1);
  await expect(await outlineItems(a)).toHaveCount(1);
  await expectStoredCount(board.id, 1);
});
