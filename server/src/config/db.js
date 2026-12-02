import mongoose from "mongoose";

const RETRY = Object.freeze({ initialMs: 1_000, maxMs: 30_000, jitter: 0.3 });

/**
 * MongoDB Atlas connection with background retry.
 *
 * - No URI configured  -> status "not_configured" (only possible in tests; env validation requires it).
 * - URI configured     -> connects in the background and keeps retrying with exponential backoff,
 *                         so the HTTP/socket server still starts and /api/health reports "down".
 * Mongoose creates collections and indexes on first connect (autoIndex).
 */
export function createDb({ uri, logger, onConnected }) {
  let stopped = false;
  let timer = null;

  function status() {
    if (!uri) return "not_configured";
    return mongoose.connection.readyState === 1 ? "up" : "down";
  }

  async function connect() {
    if (!uri) {
      logger.warn("MONGODB_URI is not set - database features are disabled until M1.");
      return;
    }

    let delay = RETRY.initialMs;
    for (let attempt = 1; !stopped; attempt++) {
      try {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 8_000 });
        logger.info("Connected to MongoDB Atlas.");
        try {
          await onConnected?.(); // e.g. build indexes (unique email) before serving traffic
        } catch (err) {
          logger.error({ err }, "Post-connect initialisation failed.");
        }
        return;
      } catch (err) {
        if (stopped) return;
        logger.error(
          { attempt, retryInMs: delay, reason: err.message },
          "MongoDB connection failed (check the Atlas URI, user and Network Access IP list).",
        );
        await new Promise((resolve) => {
          timer = setTimeout(resolve, delay * (1 + (Math.random() * 2 - 1) * RETRY.jitter));
        });
        delay = Math.min(delay * 2, RETRY.maxMs);
      }
    }
  }

  async function disconnect() {
    stopped = true;
    clearTimeout(timer);
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }

  return { connect, disconnect, status };
}
