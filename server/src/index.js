import http from "node:http";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { createApp } from "./app.js";
import { createDb } from "./config/db.js";
import { EnvError, loadEnv } from "./config/env.js";
import { DEFAULT_LIMITS, scaleLimits } from "./middleware/rateLimit.js";
import { initModels } from "./models/index.js";
import { createElementService } from "./services/elementService.js";
import { createSocketServer } from "./sockets/index.js";
import { createRealtime } from "./sockets/realtime.js";
import { createLogger } from "./utils/logger.js";
import { createShutdown } from "./utils/shutdown.js";

// server/.env (untracked). Real environment variables win over the file.
dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });

let env;
try {
  env = loadEnv();
} catch (err) {
  if (err instanceof EnvError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const logger = createLogger(env);
const db = createDb({ uri: env.MONGODB_URI, logger, onConnected: initModels });
const realtime = createRealtime({ logger });
const elementService = createElementService({ logger });
const limits = scaleLimits(DEFAULT_LIMITS, env.RATE_LIMIT_MULTIPLIER);
const app = createApp({ env, logger, getDbStatus: db.status, realtime, limits });
const server = http.createServer(app);
const io = createSocketServer(server, { env, logger, realtime, elementService });

const shutdown = createShutdown({ logger });
shutdown.register("http+socket.io", () => new Promise((resolve) => io.close(() => resolve())), 10);
// Finish the changes being saved, and answer them, BEFORE the sockets close (PRD M10-06).
shutdown.register("pending saves", () => elementService.drain(), 5);
shutdown.register("database", () => db.disconnect(), 90);
shutdown.install();

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    logger.fatal(
      `Port ${env.PORT} is already in use. Change PORT in server/.env or stop the other process.`,
    );
  } else {
    logger.fatal({ err }, "HTTP server error");
  }
  process.exit(1);
});

server.listen(env.PORT, () => {
  logger.info(`Boardly server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  db.connect(); // background; never blocks the server from starting
});

// Last-resort guards: log and exit non-zero instead of limping along in an unknown state.
process.on("unhandledRejection", (reason) => {
  logger.fatal({ reason }, "Unhandled promise rejection");
  shutdown.run("unhandledRejection").then(() => process.exit(1));
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception");
  shutdown.run("uncaughtException").then(() => process.exit(1));
});
