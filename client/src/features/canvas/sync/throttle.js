import { realTimers } from "../../../lib/timers.js";

/**
 * Run `task` at most once every `ms` milliseconds, however often call() is used.
 *
 * The first call runs at once (so a single change goes out with no delay); calls made during the
 * pause are remembered and run ONCE when the pause ends. That gives "send immediately, then batch
 * what piles up" - the 50 ms window of PRD M8-12/M8-13.
 *
 *   const throttled = createThrottle(() => sendLatest(), 50);
 *   throttled.call();    // run now, or soon
 *   throttled.flush();   // run now if something is waiting (for example when a gesture ends)
 *   throttled.cancel();  // forget what is waiting and stop the timer
 *
 * `timers` lets tests replace setTimeout/clearTimeout.
 */
export function createThrottle(task, ms, timers = realTimers) {
  let timer = null;
  let waiting = false;

  function pauseThen() {
    timer = timers.set(() => {
      timer = null;
      if (waiting) {
        waiting = false;
        task();
        pauseThen();
      }
    }, ms);
  }

  return {
    call() {
      if (timer !== null) {
        waiting = true;
        return;
      }
      task();
      pauseThen();
    },
    flush() {
      if (!waiting) return;
      waiting = false;
      task();
    },
    cancel() {
      waiting = false;
      if (timer !== null) timers.clear(timer);
      timer = null;
    },
  };
}
