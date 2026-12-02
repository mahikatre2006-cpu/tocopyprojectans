// Does this browser have what the whiteboard needs? (PRD M13-10)
//
// Boardly needs Pointer Events (mouse, touch and pen drawing), ResizeObserver (the canvas follows
// its container) and the 2D canvas. Every current version of the major desktop browsers has them;
// anything older gets a clear notice instead of a board that silently does not work.

const REQUIRED = [
  ["PointerEvent", "Pointer Events"],
  ["ResizeObserver", "ResizeObserver"],
  ["WebSocket", "WebSockets"],
];

/**
 * Returns { supported, missing: ["Pointer Events", ...] }. `win` is the browser window (a fake in tests).
 */
export function checkBrowserSupport(win = typeof window === "undefined" ? null : window) {
  if (!win) return { supported: true, missing: [] };

  const missing = REQUIRED.filter(([name]) => typeof win[name] === "undefined").map(
    ([, label]) => label,
  );

  try {
    const canvas = win.document?.createElement?.("canvas");
    if (canvas && !canvas.getContext?.("2d")) missing.push("canvas drawing");
  } catch {
    missing.push("canvas drawing");
  }
  return { supported: missing.length === 0, missing };
}
