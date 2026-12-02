// The home page ("/"): the opening screen, the seven blocks, the navbar and counter, the join form,
// the signed-in state, the calm "reduced motion" version, the phone layout, and an accessibility scan.
import axe from "axe-core";
import { expect, test } from "@playwright/test";
import { closeDb, newUser, signIn } from "../helpers.js";

test.afterAll(closeDb);

// The opening screen plays once per visit: most tests skip it (it has its own test below).
test.beforeEach(({ page }, testInfo) => {
  if (testInfo.title.includes("opening screen")) return;
  return page.addInitScript(() => sessionStorage.setItem("boardly-preloader-seen", "1"));
});

test("the opening screen counts up, sweeps away and leaves the home page", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".pre")).toBeVisible();
  await expect(page.locator(".pre__count")).toContainText("%");
  await expect(page.locator(".pre")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("the page shows, the 3D view starts, and the console stays clean", async ({ page }) => {
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    // A visitor who is not signed in gets a 401 from the sign-in check: that is normal.
    // (WebGL notices in a test browser are not errors of ours.)
    const url = message.location().url;
    if (
      message.type() === "error" &&
      !url.endsWith("favicon.ico") &&
      !url.includes("/auth/refresh") &&
      !/WebGL|GPU stall/i.test(message.text())
    ) {
      problems.push(message.text());
    }
  });

  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: /boards you can touch/i }),
  ).toBeVisible();
  await expect(page.locator("#gl")).toBeVisible();
  await expect(page.locator(".hm-hud-count")).toContainText("/ 07");
  expect(problems).toEqual([]);
});

test("the navbar goes to a section and highlights it", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Features" }).click();
  await expect(page.locator("#services")).toBeInViewport({ timeout: 10_000 });
  await expect(page.locator(".hm-links a.on")).toHaveText("Features");

  await nav.getByRole("link", { name: "Start" }).click();
  await expect(page.locator("#contact")).toBeInViewport({ timeout: 10_000 });
  await expect(page.locator(".hm-links a.on")).toHaveText("Start");
});

test("the header and the form lead to sign-up, log-in and joining a board", async ({ page }) => {
  await page.goto("/");
  const header = page.locator(".hm-nav");
  await header.getByRole("link", { name: "Get started" }).click();
  await expect(page).toHaveURL(/\/register$/);
  await page.goBack();
  await header.getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goBack();

  await page.locator("#contact").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: /^Join board/ }).click();
  await expect(page.getByText("Paste your invite code first.")).toBeVisible();
  await page.getByPlaceholder("Paste your invite code").fill("abc123");
  await page.getByRole("button", { name: /^Join board/ }).click();
  // A signed-out visitor is sent to log in first and brought back to the join page afterwards.
  await expect(page).toHaveURL(/\/login\?next=%2Fjoin%2Fabc123$/);
});

test("hovering the 3D sculpture shows a POKE tag on the cursor", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await expect(page.locator("#gl")).toBeVisible();
  await page.waitForTimeout(3000); // the sculpture needs a moment to appear
  // sweep the right half of the screen until the pointer lands on a piece (the models may change)
  const tag = page.locator(".hm-cursor span");
  let found = false;
  for (let y = 120; y < 560 && !found; y += 40) {
    for (let x = 560; x < 1100 && !found; x += 40) {
      await page.mouse.move(x, y);
      await page.waitForTimeout(60);
      found = (await tag.textContent()) === "Poke";
    }
  }
  expect(found).toBe(true);
  await page.mouse.move(120, 600, { steps: 4 });
  await expect(page.locator(".hm-cursor span")).toHaveText("");
});

test("a case opens in a window and closes again", async ({ page }) => {
  await page.goto("/");
  await page.locator("#work").evaluate((el) => window.scrollTo(0, el.offsetTop));
  await page.getByRole("button", { name: "View case" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("a signed-in visitor sees 'Open boards' instead of the sign-up links", async ({
  page,
  request,
}) => {
  const user = await newUser(request, "Lena");
  await signIn(page, user);
  await page.goto("/");
  const header = page.locator(".hm-nav");
  await expect(header.getByRole("link", { name: "Open boards" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Get started" })).toHaveCount(0);
  await header.getByRole("link", { name: "Open boards" }).click();
  await expect(page).toHaveURL(/\/boards$/);
});

test("the page has no serious accessibility problems (axe)", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.addScriptTag({ content: axe.source });
  const results = await page.evaluate(() =>
    window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } }),
  );
  const serious = results.violations
    .filter((violation) => ["serious", "critical"].includes(violation.impact))
    .map(
      (v) =>
        `${v.id} (${v.nodes[0].any[0]?.message}): ${v.nodes
          .slice(0, 3)
          .map((n) => n.target)
          .join(" | ")}`,
    );
  expect(serious).toEqual([]);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("every section is simply there, nothing is hidden", async ({ page }) => {
    await page.goto("/");
    for (const name of [
      /boards you can touch/i,
      /every great idea/i,
      "What we make possible",
      "Selected Cases",
      /from sketch to/i,
      "Built for",
      /let's make/i,
    ]) {
      const heading = page.getByRole("heading", { name }).first();
      await heading.scrollIntoViewIfNeeded();
      await expect(heading).toBeVisible();
    }
    // The manifesto text is fully filled in (white), not outlined.
    await expect(page.locator(".hm-mf-text .mw").first()).toHaveCSS(
      "-webkit-text-fill-color",
      "rgb(255, 255, 255)",
    );
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("nothing sticks out sideways, and the menu opens", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(
      page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: /Work/ }),
    ).toBeVisible();
  });
});
