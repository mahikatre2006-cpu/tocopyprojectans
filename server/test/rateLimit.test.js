import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITS, scaleLimits } from "../src/middleware/rateLimit.js";

describe("scaleLimits", () => {
  it("leaves the limits as they are for a multiplier of 1", () => {
    expect(scaleLimits(DEFAULT_LIMITS, 1)).toEqual(DEFAULT_LIMITS);
  });

  it("allows N times as many requests for every limit and keeps the time windows", () => {
    const scaled = scaleLimits(DEFAULT_LIMITS, 20);
    for (const [name, original] of Object.entries(DEFAULT_LIMITS)) {
      expect(scaled[name]).toEqual({ ...original, limit: original.limit * 20 });
    }
  });

  it("does not change the original limits", () => {
    scaleLimits(DEFAULT_LIMITS, 20);
    expect(DEFAULT_LIMITS.auth.limit).toBe(10);
  });
});
