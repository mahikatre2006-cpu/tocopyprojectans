const DEFAULT_AFTER_LOGIN = "/boards";

/**
 * Sanitise a `?next=` redirect target so it can only ever be a path inside this app
 * (prevents open redirects such as ?next=https://evil.example or ?next=//evil.example).
 */
export function safeNext(next, fallback = DEFAULT_AFTER_LOGIN) {
  if (typeof next !== "string" || next.length === 0 || next.length > 2048) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  for (const ch of next) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || ch === "\\") return fallback; // control chars, backslash
  }
  if (/^\/(login|register)(\/|\?|$)/.test(next)) return fallback; // avoid bouncing between auth pages
  return next;
}
