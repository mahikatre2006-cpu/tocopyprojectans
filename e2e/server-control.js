// Stopping and starting the end-to-end server from inside a test (AC-14: "the server restarts").
// Only ever touches the process listening on the end-to-end port, never the development servers.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { API_PORT, API_URL, serverEnv } from "./constants.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
dotenv.config({ path: fileURLToPath(new URL("../server/.env", import.meta.url)), quiet: true });

/** Kill (without warning) whatever listens on the end-to-end API port. */
export function killServer() {
  if (process.platform === "win32") {
    spawnSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Get-NetTCPConnection -LocalPort ${API_PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`,
      ],
      { stdio: "ignore" },
    );
  } else {
    spawnSync("sh", ["-c", `lsof -ti tcp:${API_PORT} -sTCP:LISTEN | xargs -r kill -9`], {
      stdio: "ignore",
    });
  }
}

async function isUp() {
  try {
    return (await fetch(`${API_URL}/health`)).ok;
  } catch {
    return false;
  }
}

/** Start a new end-to-end server (same settings as the one the config starts) and wait for it. */
export async function startServer() {
  const child = spawn(process.execPath, ["server/src/index.js"], {
    cwd: ROOT,
    env: { ...process.env, ...serverEnv(process.env.MONGODB_TEST_URI) },
    stdio: "ignore",
  });
  child.unref();
  for (let i = 0; i < 150; i += 1) {
    if (await isUp()) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("The end-to-end server did not come back.");
}
