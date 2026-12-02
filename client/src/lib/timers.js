// The real browser timers, wrapped in plain functions. Code that takes `timers` as an option uses
// these by default and tests pass fakes. (The wrapping matters: setTimeout stored on an object and
// called as object.set(...) throws "Illegal invocation" in a browser.)
export const realTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
};
