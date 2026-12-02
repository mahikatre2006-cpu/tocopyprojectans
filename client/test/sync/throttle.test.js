import { describe, expect, it } from "vitest";
import { createThrottle } from "../../src/features/canvas/sync/throttle.js";

/** Timers that only move when the test says so: `pass()` ends the pause that is running. */
function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    set: (fn) => {
      pending.set(next, fn);
      return next++;
    },
    clear: (id) => pending.delete(id),
    pass() {
      const [id, fn] = [...pending][0] ?? [];
      if (id === undefined) return false;
      pending.delete(id);
      fn();
      return true;
    },
    get running() {
      return pending.size;
    },
  };
}

describe("createThrottle", () => {
  it("runs the first call at once", () => {
    const timers = fakeTimers();
    let runs = 0;
    const throttled = createThrottle(() => (runs += 1), 50, timers);
    throttled.call();
    expect(runs).toBe(1);
  });

  it("runs the calls made during the pause only once, when the pause ends", () => {
    const timers = fakeTimers();
    let runs = 0;
    const throttled = createThrottle(() => (runs += 1), 50, timers);
    throttled.call(); // runs now
    throttled.call();
    throttled.call();
    throttled.call();
    expect(runs).toBe(1);
    timers.pass();
    expect(runs).toBe(2); // the three waiting calls became one run
  });

  it("goes quiet when nothing was waiting at the end of the pause", () => {
    const timers = fakeTimers();
    let runs = 0;
    const throttled = createThrottle(() => (runs += 1), 50, timers);
    throttled.call();
    timers.pass(); // nothing waited
    expect(runs).toBe(1);
    expect(timers.running).toBe(0);
    throttled.call(); // a later call is immediate again
    expect(runs).toBe(2);
  });

  it("keeps a steady pace while calls keep coming", () => {
    const timers = fakeTimers();
    let runs = 0;
    const throttled = createThrottle(() => (runs += 1), 50, timers);
    throttled.call();
    for (let pause = 1; pause <= 3; pause += 1) {
      throttled.call();
      timers.pass();
      expect(runs).toBe(1 + pause);
    }
  });

  it("flush runs what is waiting right now, once", () => {
    const timers = fakeTimers();
    let runs = 0;
    const throttled = createThrottle(() => (runs += 1), 50, timers);
    throttled.call();
    throttled.call(); // waiting
    throttled.flush();
    expect(runs).toBe(2);
    throttled.flush(); // nothing waiting any more
    expect(runs).toBe(2);
    timers.pass(); // and the pause ending does not run it a third time
    expect(runs).toBe(2);
  });

  it("flush does nothing when nothing is waiting", () => {
    const throttled = createThrottle(() => expect.fail("must not run"), 50, fakeTimers());
    throttled.flush();
  });

  it("cancel forgets what is waiting and stops the timer", () => {
    const timers = fakeTimers();
    let runs = 0;
    const throttled = createThrottle(() => (runs += 1), 50, timers);
    throttled.call();
    throttled.call();
    throttled.cancel();
    expect(timers.running).toBe(0);
    expect(runs).toBe(1);
    throttled.call(); // works again, immediately
    expect(runs).toBe(2);
  });
});
