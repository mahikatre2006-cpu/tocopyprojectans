// End-to-end tests (PRD M15-04): a real browser (Chrome) drives the real app against the Atlas TEST
// database. `npm run test:e2e` starts its own server and client on separate ports, so it never
// touches the ones you use for development (4000 / 5173).
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { defineConfig } from "@playwright/test";
import { API_PORT, CLIENT_PORT, serverEnv } from "./constants.js";

dotenv.config({ path: fileURLToPath(new URL("../server/.env", import.meta.url)), quiet: true });

const TEST_URI = process.env.MONGODB_TEST_URI;
if (!TEST_URI) {
  throw new Error("MONGODB_TEST_URI is not set in server/.env - the end-to-end tests need it.");
}
// The database name is the path after the host list (a plain URL parser cannot read Atlas' multi-host form).
const databaseName = TEST_URI.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/)?.[1] ?? "";
if (!/test/i.test(databaseName)) {
  throw new Error("Refusing to run: MONGODB_TEST_URI does not name a database containing 'test'.");
}

const root = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./cleanup.js",
  globalTeardown: "./teardown.js",
  // One shared database and a handful of throwaway users: tests run one after the other.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: "./results",
  use: {
    baseURL: `http://localhost:${CLIENT_PORT}`,
    channel: "chrome", // the Chrome that is already installed; no browser download needed
    headless: true,
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node server/src/index.js",
      cwd: root,
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: serverEnv(TEST_URI),
    },
    {
      command: `node ../node_modules/vite/bin/vite.js --port ${CLIENT_PORT}`,
      cwd: `${root}client`,
      url: `http://localhost:${CLIENT_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        VITE_API_URL: `http://localhost:${API_PORT}/api`,
        VITE_SOCKET_URL: `http://localhost:${API_PORT}`,
      },
    },
  ],
});
