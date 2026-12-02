// The demo seed (`npm run seed`) gives a ready board for demos: it opens with everything on it for
// the owner, and the viewer can look but not draw. (Runs against the TEST database, never your own.)
import { expect, test } from "@playwright/test";
import { seedDemo } from "../../server/src/tools/seedDemo.js";
import { canvasOf, closeDb, connectDb, openBoard, outlineItems, signIn } from "../helpers.js";

test.afterAll(closeDb);

test("the demo board opens with all its elements, and the demo viewer cannot draw", async ({
  browser,
}) => {
  await connectDb();
  const demo = await seedDemo({ bcryptCost: 4 });
  const login = (email) => ({ email, password: demo.password });

  const alice = await (await browser.newContext()).newPage();
  await signIn(alice, login("demo.alice@example.test"));
  await openBoard(alice, demo.board.id);
  await expect(alice.getByText("Your role: Owner")).toBeVisible();
  await expect(await outlineItems(alice)).toHaveCount(demo.elements);
  await alice.getByRole("button", { name: "Fit" }).click(); // zoom to show everything
  await expect(canvasOf(alice)).toBeVisible();
  await alice.screenshot({ path: "e2e/results/demo-board.png" });

  const cara = await (await browser.newContext()).newPage();
  await signIn(cara, login("demo.cara@example.test"));
  await openBoard(cara, demo.board.id);
  await expect(cara.getByText("Your role: Viewer (view only)")).toBeVisible();
  await expect(cara.getByRole("toolbar").getByRole("button", { name: /^Pen/ })).toBeDisabled();
  await expect(await outlineItems(cara)).toHaveCount(demo.elements);
});
