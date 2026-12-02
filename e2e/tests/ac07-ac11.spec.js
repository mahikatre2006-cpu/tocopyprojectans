// AC-07 owner controls, AC-08 drawing tools, AC-09 undo and redo, AC-10 dashboard, AC-11 export.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  addNote,
  apiAs,
  canvasBox,
  closeDb,
  dragOnCanvas,
  expectStoredCount,
  joinWith,
  newUser,
  openBoard,
  outlineItems,
  ownerAndEditor,
  pickTool,
  signIn,
  storedElements,
} from "../helpers.js";

test.afterAll(closeDb);

test("AC-07: a user who creates a board owns it and sees the owner-only controls", async ({
  browser,
  request,
}) => {
  const user = await newUser(request, "Ola");
  const page = await (await browser.newContext()).newPage();
  await signIn(page, user);

  await page.getByRole("button", { name: "New board" }).click();
  await page.getByLabel("Board name (optional)").fill("My first board");
  await page.getByRole("button", { name: "Create board" }).click();

  await expect(page).toHaveURL(/\/board\//);
  await expect(page.getByText("Your role: Owner")).toBeVisible();
  for (const name of ["Share", "Rename board", "Delete board"]) {
    await expect(page.getByRole("button", { name })).toBeVisible();
  }

  // A person who was only invited as an editor does not get them.
  const boardId = page.url().split("/board/")[1];
  const editor = await newUser(request, "Eddie");
  await joinWith(request, editor, await apiAs(request, user).createInvite(boardId, "editor"));
  const editorPage = await (await browser.newContext()).newPage();
  await signIn(editorPage, editor);
  await openBoard(editorPage, boardId);
  await expect(editorPage.getByText("Your role: Editor")).toBeVisible();
  for (const name of ["Share", "Rename board", "Delete board"]) {
    await expect(editorPage.getByRole("button", { name })).toHaveCount(0);
  }
});

test("AC-08: every tool makes the right element, colours apply, the eraser removes only what it touches", async ({
  browser,
  request,
}) => {
  const user = await newUser(request, "Ines");
  const board = await apiAs(request, user).createBoard("AC-08 board");
  const page = await (await browser.newContext()).newPage();
  await signIn(page, user);
  await openBoard(page, board.id);

  // A colour from the palette is used by what is drawn next.
  const swatch = page.getByRole("button", { name: /^#[0-9A-Fa-f]{6}$/ }).nth(2);
  const chosen = (await swatch.getAttribute("aria-label")).toUpperCase();
  await swatch.click();

  await pickTool(page, "Pen");
  await dragOnCanvas(page, [
    [100, 100],
    [200, 70],
    [300, 100],
  ]);
  const shapes = [
    [
      "Rectangle",
      [
        [100, 180],
        [220, 240],
      ],
    ],
    [
      "Ellipse",
      [
        [260, 180],
        [380, 240],
      ],
    ],
    [
      "Line",
      [
        [100, 300],
        [220, 340],
      ],
    ],
    [
      "Arrow",
      [
        [260, 300],
        [380, 340],
      ],
    ],
  ];
  for (const [tool, points] of shapes) {
    await pickTool(page, tool);
    await dragOnCanvas(page, points);
  }
  await pickTool(page, "Text");
  const box = await canvasBox(page);
  await page.mouse.click(box.x + 500, box.y + 260);
  await page.getByLabel("Text", { exact: true }).fill("Plain words");
  await page.keyboard.press("Control+Enter");

  await expectStoredCount(board.id, 6);
  const stored = await storedElements(board.id);
  expect(stored.map((e) => e.type).sort()).toEqual([
    "shape",
    "shape",
    "shape",
    "shape",
    "stroke",
    "text",
  ]);
  expect(
    stored
      .filter((e) => e.type === "shape")
      .map((e) => e.data.kind)
      .sort(),
  ).toEqual(["arrow", "ellipse", "line", "rect"]);
  const stroke = stored.find((e) => e.type === "stroke");
  expect(stroke.data.color.toUpperCase()).toBe(chosen);
  expect(stored.find((e) => e.type === "text").data.text).toBe("Plain words");

  // The eraser dragged across the stroke removes the stroke and nothing else.
  await pickTool(page, "Eraser");
  await dragOnCanvas(page, [
    [200, 40],
    [200, 130],
  ]);
  await expectStoredCount(board.id, 5);
  const left = await storedElements(board.id);
  expect(left.some((e) => e.id === stroke.id)).toBe(false);
  expect(left.map((e) => e.id).sort()).toEqual(
    stored
      .filter((e) => e.id !== stroke.id)
      .map((e) => e.id)
      .sort(),
  );
});

test("AC-09: after three strokes, undo twice and redo once leaves two of them and the other person's work", async ({
  browser,
  request,
}) => {
  const { board, ownerPage: a, editorPage: b } = await ownerAndEditor(browser, request);

  await pickTool(b, "Pen");
  await dragOnCanvas(b, [
    [100, 330],
    [200, 310],
    [300, 330],
  ]);
  await expectStoredCount(board.id, 1);
  const bobsId = (await storedElements(board.id))[0].id;
  await expect(await outlineItems(a)).toHaveCount(1);

  await pickTool(a, "Pen");
  for (const y of [100, 160, 220]) {
    await dragOnCanvas(a, [
      [100, y],
      [200, y - 20],
      [300, y],
    ]);
  }
  await expectStoredCount(board.id, 4);

  const undo = a.getByRole("toolbar").getByRole("button", { name: /^Undo/ });
  const redo = a.getByRole("toolbar").getByRole("button", { name: /^Redo/ });
  await undo.click();
  await expectStoredCount(board.id, 3);
  await undo.click();
  await expectStoredCount(board.id, 2);
  await redo.click();
  await expectStoredCount(board.id, 3);

  // Two of A's strokes and B's one remain, for everybody.
  const stored = await storedElements(board.id);
  expect(stored.some((e) => e.id === bobsId)).toBe(true);
  await expect(await outlineItems(a)).toHaveCount(3);
  await expect(await outlineItems(b)).toHaveCount(3);
});

test("AC-10: the dashboard lists boards I own and boards I joined, with roles, and the filters work", async ({
  browser,
  request,
}) => {
  const me = await newUser(request, "Mia");
  const other = await newUser(request, "Otto");
  const mine = apiAs(request, me);
  await mine.createBoard("Mine one");
  await mine.createBoard("Mine two");
  const theirs = apiAs(request, other);
  const shared = await theirs.createBoard("Otto's board");
  await joinWith(request, me, await theirs.createInvite(shared.id, "viewer"));

  const page = await (await browser.newContext()).newPage();
  await signIn(page, me);
  const cards = page.locator("li", { has: page.getByRole("heading", { level: 2 }) });
  await expect(cards).toHaveCount(3);
  await expect(cards.filter({ hasText: "Mine one" })).toContainText("Owner");
  await expect(cards.filter({ hasText: "Mine two" })).toContainText("Owner");
  await expect(cards.filter({ hasText: "Otto's board" })).toContainText("Viewer");
  await expect(cards.filter({ hasText: "Otto's board" })).toContainText("owned by Otto");

  await page.getByRole("button", { name: "Owned" }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: "Joined" }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Otto's board");
  await page.getByRole("button", { name: "All" }).click();
  await expect(cards).toHaveCount(3);
});

test("AC-11: exporting a board with content downloads a PNG image", async ({
  browser,
  request,
}) => {
  const user = await newUser(request, "Eva");
  const board = await apiAs(request, user).createBoard("AC-11 board");
  const page = await (await browser.newContext()).newPage();
  await signIn(page, user);
  await openBoard(page, board.id);

  await pickTool(page, "Pen");
  await dragOnCanvas(page, [
    [100, 100],
    [200, 70],
    [300, 100],
  ]);
  await pickTool(page, "Rectangle");
  await dragOnCanvas(page, [
    [120, 200],
    [260, 280],
  ]);
  await addNote(page, [400, 250], "Exported");
  await expectStoredCount(board.id, 3);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export PNG" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  const bytes = readFileSync(await download.path());

  // A real PNG file (signature and header), with a size, and not an empty picture.
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  expect(width).toBeGreaterThan(100);
  expect(height).toBeGreaterThan(100);
  expect(bytes.length).toBeGreaterThan(2_000);
});
