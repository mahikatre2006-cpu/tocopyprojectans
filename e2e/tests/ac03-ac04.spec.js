// AC-03 (a note moved by one person moves for everyone) and
// AC-04 (people see each other's cursor with a name, and it goes away when they leave).
import { expect, test } from "@playwright/test";
import {
  addNote,
  apiAs,
  canvasBox,
  closeDb,
  dragOnCanvas,
  expectStoredCount,
  isNear,
  joinWith,
  newUser,
  outlineItems,
  ownerAndEditor,
  pageOnBoard,
  pickTool,
  pixelAt,
  storedElements,
} from "../helpers.js";

test.afterAll(closeDb);

const NOTE_GREEN = [0xa8, 0xef, 0xcf]; // the default note colour

test("AC-03: a note added and dragged by A shows at its new place, with its text, for B", async ({
  browser,
  request,
}) => {
  const { board, ownerPage: a, editorPage: b } = await ownerAndEditor(browser, request);

  await addNote(a, [250, 250], "Ideas for Monday");
  await expectStoredCount(board.id, 1);
  await expect(await outlineItems(b)).toHaveCount(1);
  await expect(await outlineItems(b)).toContainText("Ideas for Monday");

  const before = (await storedElements(board.id))[0];
  expect(before.type).toBe("note");

  // A drags it right and down; the Select tool moves what is under the pointer.
  await pickTool(a, "Select");
  await dragOnCanvas(a, [
    [250, 250],
    [330, 290],
    [400, 310],
  ]);

  await expect
    .poll(async () => (await storedElements(board.id))[0].data.x, { timeout: 15_000 })
    .toBeGreaterThan(before.data.x + 100);
  const after = (await storedElements(board.id))[0];
  expect(after.data.text).toBe("Ideas for Monday");
  expect(after.data.color).toBe(before.data.color);
  expect(after.data.y).toBeGreaterThan(before.data.y + 30);

  // B's own canvas shows the note at the new place and not at the old one (checked in pixels, a
  // point inside the note's bottom left corner, well below the line of text).
  const movedBy = { x: after.data.x - before.data.x, y: after.data.y - before.data.y };
  const insideNew = [250 - 80 + movedBy.x, 250 + 80 + movedBy.y];
  const insideOld = [250 - 80, 250 + 80];
  await expect
    .poll(async () => isNear(await pixelAt(b, insideNew), NOTE_GREEN), { timeout: 10_000 })
    .toBe(true);
  expect(isNear(await pixelAt(b, insideOld), NOTE_GREEN)).toBe(false);
});

test("AC-04: B and C see A's cursor with A's name while A moves, and not after A leaves", async ({
  browser,
  request,
}) => {
  const {
    owner,
    board,
    ownerPage: a,
    editorPage: b,
  } = await ownerAndEditor(browser, request, ["Alice", "Bob"]);
  const carol = await newUser(request, "Carol");
  await joinWith(request, carol, await apiAs(request, owner).createInvite(board.id, "viewer"));
  const c = await pageOnBoard(browser, carol, board.id);

  const cursorOnB = b.locator(`[data-cursor="${owner.id}"]`);
  const cursorOnC = c.locator(`[data-cursor="${owner.id}"]`);
  const box = await canvasBox(a);

  // A sweeps the pointer across the canvas.
  const sweep = async (fromX, toX) => {
    await a.mouse.move(box.x + fromX, box.y + 200);
    for (let x = fromX; x <= toX; x += 20) await a.mouse.move(box.x + x, box.y + 200 + (x % 40));
  };
  await sweep(100, 200);
  for (const cursor of [cursorOnB, cursorOnC]) {
    await expect(cursor).toContainText("Alice");
    await expect(cursor).toHaveCSS("opacity", "1");
  }
  const first = await cursorOnB.evaluate((node) => node.style.transform);

  await sweep(300, 420); // it follows the movement
  await expect
    .poll(() => cursorOnB.evaluate((node) => node.style.transform), { timeout: 5_000 })
    .not.toBe(first);

  await a.goto("/boards"); // A leaves the board
  await expect(cursorOnB).toHaveCount(0);
  await expect(cursorOnC).toHaveCount(0);
});
