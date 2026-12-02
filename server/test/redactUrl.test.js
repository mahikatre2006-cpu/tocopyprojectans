import { describe, expect, it } from "vitest";
import { hideInviteCode } from "../src/utils/redactUrl.js";

describe("hideInviteCode", () => {
  it("hides the code in a preview and in a join URL", () => {
    expect(hideInviteCode("/api/invites/K7Q2M9XPA4")).toBe("/api/invites/[code]");
    expect(hideInviteCode("/api/invites/K7Q2M9XPA4/join")).toBe("/api/invites/[code]/join");
  });

  it("hides it when there is a query string, and keeps the query", () => {
    expect(hideInviteCode("/api/invites/K7Q2M9XPA4?x=1")).toBe("/api/invites/[code]?x=1");
  });

  it("leaves every other URL as it is", () => {
    for (const url of [
      "/api/health",
      "/api/boards/665f1c2e9b1d8a00cccccccc/invites",
      "/api/join",
    ]) {
      expect(hideInviteCode(url)).toBe(url);
    }
  });
});
