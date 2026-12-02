// Shared helpers for the end-to-end tests. People and boards are created through the API (fast);
// everything the tests are ABOUT is done in the browser, like a real user would.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { expect } from "@playwright/test";
import { Element, initModels } from "../server/src/models/index.js";
import { API_URL, CLIENT_URL } from "./constants.js";

dotenv.config({ path: fileURLToPath(new URL("../server/.env", import.meta.url)), quiet: true });

const PASSWORD = "E2e-test-Pass-123";
const json = { Origin: CLIENT_URL }; // the auth routes only answer allowed browser origins

/** Register a throwaway user (e-mail `e2e-...@example.test`, removed by cleanup.js). */
export async function newUser(request, name) {
  const email = `e2e-${name.toLowerCase()}-${randomBytes(3).toString("hex")}@example.test`;
  const res = await request.post(`${API_URL}/auth/register`, {
    headers: json,
    data: { email, password: PASSWORD, displayName: name },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const body = await res.json();
  return { id: body.user.id, email, password: PASSWORD, name, token: body.accessToken };
}

/** Talk to the REST API as `user` (used for set-up and for checking results). */
export function apiAs(request, user) {
  const headers = { Authorization: `Bearer ${user.token}` };
  const call = async (method, path, data) => {
    const res = await request.fetch(`${API_URL}${path}`, { method, headers, data });
    return { status: res.status(), body: res.status() === 204 ? null : await res.json() };
  };
  return {
    call,
    async createBoard(name = "E2E board") {
      const { body } = await call("POST", "/boards", { name });
      return body.board;
    },
    async createInvite(boardId, role = "editor", options = {}) {
      const { body } = await call("POST", `/boards/${boardId}/invites`, {
        role,
        expiresInDays: 7,
        maxUses: null,
        ...options,
      });
      return body.invite;
    },
    async members(boardId) {
      const { body } = await call("GET", `/boards/${boardId}/members`);
      return body.members;
    },
    async setRole(boardId, userId, role) {
      return call("PATCH", `/boards/${boardId}/members/${userId}`, { role });
    },
    async listBoards(query = "") {
      const { body } = await call("GET", `/boards${query}`);
      return body;
    },
  };
}

/** Sign in through the real login form. */
export async function signIn(page, user) {
  // The tests were written for the black workspace; the white one has its own test (canvas-mode.spec.js).
  await page.addInitScript(() => localStorage.setItem("boardly-canvas-mode", "dark"));
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/boards/);
}

/** Open a board and wait until it is live (connected and every saved element drawn). */
export async function openBoard(page, boardId) {
  await page.goto(`/board/${boardId}`);
  await expect(canvasOf(page)).toBeVisible();
  await expect(page.getByText(/Connected/).first()).toBeVisible();
}

export const canvasOf = (page) => page.getByRole("application", { name: "Whiteboard canvas" });

// On desktop the canvas fills the window and tools float over its edges. Test coordinates count from
// a point clear of them (180 right, 150 down), so every test draws on open canvas.
const INSET = { x: 180, y: 150 };

/** The canvas box, moved to start where open canvas starts. */
export async function canvasBox(page) {
  const box = await canvasOf(page).boundingBox();
  return { ...box, x: box.x + INSET.x, y: box.y + INSET.y };
}

/** Pick a tool by its toolbar button (for example "Pen" or "Note"). */
export async function pickTool(page, name) {
  await page
    .getByRole("toolbar")
    .getByRole("button", { name: new RegExp(`^${name}\\b`) })
    .click();
}

/** Drag the mouse along a few points inside the canvas (coordinates relative to its top left). */
export async function dragOnCanvas(page, points) {
  const box = await canvasBox(page);
  const at = ([x, y]) => [box.x + x, box.y + y];
  await page.mouse.move(...at(points[0]));
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...at(point), { steps: 6 });
  await page.mouse.up();
}

/** Draw one pen stroke from `from` to `to` (a gentle curve, so it has several points). */
export async function drawStroke(page, from, to) {
  await pickTool(page, "Pen");
  const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 - 20];
  await dragOnCanvas(page, [from, mid, to]);
}

// --- looking at the database (the truth the tests compare the screen with) ----------------------

let connected = false;
export async function connectDb() {
  if (!connected) {
    await mongoose.connect(process.env.MONGODB_TEST_URI, { serverSelectionTimeoutMS: 15_000 });
    if (!/test/i.test(mongoose.connection.name)) throw new Error("not a test database");
    await initModels();
    connected = true;
  }
}

/** The stored elements of a board, in drawing order. */
export async function storedElements(boardId) {
  await connectDb();
  return Element.find({ boardId }).sort({ z: 1, id: 1 }).lean();
}

export async function closeDb() {
  if (connected) await mongoose.disconnect();
  connected = false;
}

/** Wait until the database holds `count` elements for the board (saving is asynchronous). */
export async function expectStoredCount(boardId, count) {
  await expect
    .poll(async () => (await storedElements(boardId)).length, { timeout: 15_000 })
    .toBe(count);
}

// --- what a person can see (the Outline panel lists everything on the board in words) -----------

const outlineOf = (page) => page.getByRole("region", { name: "Outline of the board" });

/** Open the Outline panel if it is closed, and return its list items. */
export async function outlineItems(page) {
  if (!(await outlineOf(page).isVisible())) {
    await page.getByRole("button", { name: "Outline", exact: true }).click();
  }
  await expect(outlineOf(page)).toBeVisible();
  return outlineOf(page).getByRole("listitem");
}

// --- people on boards ---------------------------------------------------------------------------

/** Make `user` a member of the board with the role of `invite` (through the API, no clicking). */
export async function joinWith(request, user, invite) {
  const res = await apiAs(request, user).call("POST", `/invites/${invite.code}/join`);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
}

/** A new browser window, signed in as `user` and showing the board. */
export async function pageOnBoard(browser, user, boardId) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, user);
  await openBoard(page, boardId);
  return page;
}

/** An owner and an editor, both with the board open. */
export async function ownerAndEditor(browser, request, names = ["Alice", "Bob"]) {
  const [owner, editor] = [await newUser(request, names[0]), await newUser(request, names[1])];
  const api = apiAs(request, owner);
  const board = await api.createBoard(`E2E ${names.join(" and ")}`);
  await joinWith(request, editor, await api.createInvite(board.id, "editor"));
  const ownerPage = await pageOnBoard(browser, owner, board.id);
  const editorPage = await pageOnBoard(browser, editor, board.id);
  return { owner, editor, board, ownerPage, editorPage };
}

// --- text and notes -------------------------------------------------------------------------------

/** Put a sticky note with this text at a spot on the canvas. */
export async function addNote(page, at, text) {
  await pickTool(page, "Note");
  const box = await canvasBox(page);
  await page.mouse.click(box.x + at[0], box.y + at[1]);
  await page.getByLabel("Sticky note text").fill(text);
  await page.keyboard.press("Control+Enter");
}

// --- looking at pixels ----------------------------------------------------------------------------

/** The colour [r, g, b] of the canvas at a point (relative to the canvas top left). */
export async function pixelAt(page, [x, y]) {
  return canvasOf(page)
    .locator("canvas")
    .first()
    .evaluate(
      (canvas, [px, py]) => {
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const data = canvas.getContext("2d").getImageData(px * scaleX, py * scaleY, 1, 1).data;
        return [data[0], data[1], data[2]];
      },
      [x + INSET.x, y + INSET.y],
    );
}

export const isNear = ([r, g, b], [r2, g2, b2], tolerance = 14) =>
  Math.abs(r - r2) <= tolerance && Math.abs(g - g2) <= tolerance && Math.abs(b - b2) <= tolerance;
