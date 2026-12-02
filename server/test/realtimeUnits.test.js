import { describe, expect, it } from "vitest";
import { PRESENCE_COLORS } from "@boardly/shared";
import { createTokenBucket } from "../src/utils/tokenBucket.js";
import { createRoomRegistry } from "../src/sockets/roomRegistry.js";

describe("token bucket", () => {
  it("allows a burst, then refuses until it refills", () => {
    let time = 0;
    const bucket = createTokenBucket({ perSecond: 10, burst: 5, now: () => time });
    expect(bucket.take(5)).toBe(true);
    expect(bucket.take(1)).toBe(false);
    time += 200; // refills 2 tokens
    expect(bucket.take(2)).toBe(true);
    expect(bucket.take(1)).toBe(false);
  });

  it("never holds more than the burst size", () => {
    let time = 0;
    const bucket = createTokenBucket({ perSecond: 100, burst: 3, now: () => time });
    time += 60_000;
    expect(bucket.take(3)).toBe(true);
    expect(bucket.take(1)).toBe(false);
  });

  it("refuses a cost larger than the whole bucket", () => {
    const bucket = createTokenBucket({ perSecond: 1, burst: 3 });
    expect(bucket.take(4)).toBe(false);
  });
});

describe("room registry", () => {
  const person = (userId, socketId, role = "editor") => ({
    userId,
    displayName: `User ${userId}`,
    role,
    socketId,
  });

  it("lists a person once even with two tabs, and leaves only when the last tab closes", () => {
    const registry = createRoomRegistry();
    expect(registry.add("b1", person("u1", "s1")).isNewPerson).toBe(true);
    expect(registry.add("b1", person("u1", "s2")).isNewPerson).toBe(false);
    expect(registry.list("b1")).toHaveLength(1);
    expect(registry.list("b1")[0].connections).toBe(2);

    expect(registry.remove("b1", "u1", "s1").wasLast).toBe(false);
    expect(registry.has("b1", "u1")).toBe(true);
    expect(registry.remove("b1", "u1", "s2").wasLast).toBe(true);
    expect(registry.has("b1", "u1")).toBe(false);
    expect(registry.peopleCount("b1")).toBe(0);
  });

  it("gives different people different colours, keeping a person's colour for their stay", () => {
    const registry = createRoomRegistry();
    const colors = ["u1", "u2", "u3"].map((id) => registry.add("b1", person(id, id)).entry.color);
    expect(new Set(colors).size).toBe(3);
    expect(registry.add("b1", person("u1", "other-tab")).entry.color).toBe(colors[0]);
  });

  it("reuses the least used colours when there are more people than colours", () => {
    const registry = createRoomRegistry();
    for (let i = 0; i < PRESENCE_COLORS.length + 1; i += 1)
      registry.add("b1", person(`u${i}`, `s${i}`));
    const counts = new Map();
    for (const entry of registry.list("b1"))
      counts.set(entry.color, (counts.get(entry.color) ?? 0) + 1);
    expect(Math.max(...counts.values())).toBe(2);
    expect([...counts.values()].filter((n) => n === 2)).toHaveLength(1);
  });

  it("answers who may edit, and follows role changes", () => {
    const registry = createRoomRegistry();
    registry.add("b1", person("viewer", "s1", "viewer"));
    registry.add("b1", person("editor", "s2", "editor"));
    registry.add("b1", person("owner", "s3", "owner"));
    expect(registry.canEdit("b1", "viewer")).toBe(false);
    expect(registry.canEdit("b1", "editor")).toBe(true);
    expect(registry.canEdit("b1", "owner")).toBe(true);
    expect(registry.canEdit("b1", "stranger")).toBe(false);
    expect(registry.canEdit("other-board", "editor")).toBe(false);

    registry.setRole("b1", "viewer", "editor");
    expect(registry.canEdit("b1", "viewer")).toBe(true);
  });

  it("keeps boards apart and can forget a person or a whole board", () => {
    const registry = createRoomRegistry();
    registry.add("b1", person("u1", "s1"));
    registry.add("b2", person("u1", "s2"));
    registry.removePerson("b1", "u1");
    expect(registry.has("b1", "u1")).toBe(false);
    expect(registry.has("b2", "u1")).toBe(true);
    registry.clear("b2");
    expect(registry.peopleCount("b2")).toBe(0);
  });
});
