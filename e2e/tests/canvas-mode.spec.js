// The white and the black workspace: default ink is black on white and white on black, the saved
// colour never changes, and the choice is only a personal viewing setting.
import { expect, test } from "@playwright/test";
import {
  apiAs,
  closeDb,
  dragOnCanvas,
  drawStroke,
  isNear,
  newUser,
  openBoard,
  pickTool,
  pixelAt,
  signIn,
  storedElements,
} from "../helpers.js";

test.afterAll(closeDb);

/** The plain background colour near a point: along a short run of pixels, the one furthest from the grid colour. */
async function backgroundAt(page, [x, y], lightest) {
  let best = await pixelAt(page, [x, y]);
  for (let dx = 1; dx < 26; dx += 1) {
    const colour = await pixelAt(page, [x + dx, y]);
    if (lightest ? colour[0] > best[0] : colour[0] < best[0]) best = colour;
  }
  return best;
}

/** The colour of the stroke: the pixel in a column of the canvas that is furthest from `background`. */
async function strokeColour(page, background) {
  let best = background;
  let bestGap = -1;
  for (let y = 250; y <= 320; y += 1) {
    const colour = await pixelAt(page, [450, y]);
    const gap = Math.abs(colour[0] - background[0]);
    if (gap > bestGap) [best, bestGap] = [colour, gap];
  }
  return best;
}

test("the default ink is black on the white workspace and white on the black one", async ({
  page,
  request,
}) => {
  const user = await newUser(request, "Mode");
  const board = await apiAs(request, user).createBoard("Mode board");
  await signIn(page, user); // starts on the black workspace in tests
  await openBoard(page, board.id);

  const BLACK = [16, 26, 92]; // the dark workspace (#101A5C, deep ink blue)
  const WHITE = [255, 255, 255];
  const empty = [200, 100];

  await drawStroke(page, [300, 300], [600, 300]);
  await expect
    .poll(async () => isNear(await strokeColour(page, BLACK), [241, 245, 249], 20))
    .toBe(true);
  expect(isNear(await backgroundAt(page, empty, false), BLACK, 6)).toBe(true);

  await page.getByRole("button", { name: "Dark mode" }).click();
  await expect(page.getByRole("button", { name: "Dark mode" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  // The whole screen switched, not only the canvas.
  await expect(page.locator("body")).toHaveAttribute("data-canvas", "light");
  await expect(page.locator(".board-canvas")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect.poll(async () => isNear(await backgroundAt(page, empty, true), WHITE, 6)).toBe(true);
  expect(isNear(await strokeColour(page, WHITE), [11, 11, 12], 20)).toBe(true);

  // What is saved on the board is the same in both modes.
  const [saved] = await storedElements(board.id);
  expect(saved.data.color.toUpperCase()).toBe("#F1F5F9");

  // The choice is kept in this browser (not on the board).
  expect(await page.evaluate(() => localStorage.getItem("boardly-canvas-mode"))).toBe("light");
});

test("dragging empty space with the Select tool moves the view around the board", async ({
  page,
  request,
}) => {
  const user = await newUser(request, "Pan");
  const board = await apiAs(request, user).createBoard("Pan board");
  await signIn(page, user);
  await openBoard(page, board.id);
  const BLACK = [16, 26, 92]; // the dark workspace (#101A5C, deep ink blue)

  await drawStroke(page, [300, 300], [600, 300]);
  await expect
    .poll(async () => isNear(await strokeColour(page, BLACK), [241, 245, 249], 20))
    .toBe(true);

  await pickTool(page, "Select");
  await dragOnCanvas(page, [
    [500, 330],
    [700, 330],
    [900, 330],
  ]);

  // The stroke moved right with the view, so column 450 has only the faint grid now ...
  await expect.poll(async () => isNear(await strokeColour(page, BLACK), BLACK, 60)).toBe(true);
  // ... and nothing on the board itself changed.
  const [saved] = await storedElements(board.id);
  expect(saved.data.x).toBeLessThan(400);
});
