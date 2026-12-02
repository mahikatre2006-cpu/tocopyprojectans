/**
 * A "token bucket" rate limiter: the bucket holds up to `burst` tokens and refills at
 * `perSecond`. Each action costs tokens; when the bucket is empty the action is refused.
 * That allows a short burst (a big paste) but not a sustained flood.
 */
export function createTokenBucket({ perSecond, burst, now = Date.now }) {
  let tokens = burst;
  let last = now();

  return {
    /** Try to spend `cost` tokens. Returns true when allowed. */
    take(cost = 1) {
      const time = now();
      tokens = Math.min(burst, tokens + ((time - last) / 1000) * perSecond);
      last = time;
      if (tokens < cost) return false;
      tokens -= cost;
      return true;
    },
  };
}
