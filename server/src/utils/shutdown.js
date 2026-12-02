/**
 * Graceful shutdown coordinator.
 *
 * Modules register hooks; on SIGINT/SIGTERM they run in ascending `phase` order, each bounded by
 * the overall timeout. Phases used by this project:
 *     5  finish the changes being saved, and answer them (PRD M10-06)
 *    10  stop accepting connections (HTTP + Socket.IO)
 *    90  close the database
 */
export function createShutdown({ logger, timeoutMs = 10_000 }) {
  const hooks = [];
  let running = null;

  function register(name, fn, phase = 50) {
    hooks.push({ name, fn, phase });
  }

  function run(reason) {
    if (running) return running;

    running = (async () => {
      logger.info({ reason }, "Shutting down...");
      const deadline = setTimeout(() => {
        logger.error("Shutdown timed out - forcing exit.");
        process.exit(1);
      }, timeoutMs);
      deadline.unref();

      let failed = false;
      for (const hook of [...hooks].sort((a, b) => a.phase - b.phase)) {
        try {
          await hook.fn();
          logger.debug({ hook: hook.name }, "shutdown hook done");
        } catch (err) {
          failed = true;
          logger.error({ err, hook: hook.name }, "shutdown hook failed");
        }
      }
      clearTimeout(deadline);
      logger.info("Shutdown complete.");
      return failed ? 1 : 0;
    })();

    return running;
  }

  /** Wire OS signals. A second signal while shutting down forces an immediate exit. */
  function install() {
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.on(signal, () => {
        if (running) {
          logger.warn({ signal }, "Second signal received - forcing exit.");
          process.exit(1);
        }
        run(signal).then((code) => process.exit(code));
      });
    }
  }

  return { register, run, install };
}
