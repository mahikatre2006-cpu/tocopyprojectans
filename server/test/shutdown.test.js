import { describe, expect, it } from "vitest";
import { createShutdown } from "../src/utils/shutdown.js";

const silent = { info() {}, warn() {}, error() {}, debug() {} };

describe("createShutdown", () => {
  it("runs hooks in ascending phase order, regardless of registration order", async () => {
    const order = [];
    const shutdown = createShutdown({ logger: silent });
    shutdown.register("database", () => order.push("database"), 90);
    shutdown.register("flush", () => order.push("flush"), 30);
    shutdown.register("sockets", () => order.push("sockets"), 10);

    expect(await shutdown.run("test")).toBe(0);
    expect(order).toEqual(["sockets", "flush", "database"]);
  });

  it("keeps going when a hook fails and reports a non-zero result", async () => {
    const order = [];
    const shutdown = createShutdown({ logger: silent });
    shutdown.register("bad", () => Promise.reject(new Error("boom")), 10);
    shutdown.register("database", () => order.push("database"), 90);

    expect(await shutdown.run("test")).toBe(1);
    expect(order).toEqual(["database"]);
  });

  it("runs only once when called repeatedly", async () => {
    let calls = 0;
    const shutdown = createShutdown({ logger: silent });
    shutdown.register("once", () => calls++, 10);

    await Promise.all([shutdown.run("a"), shutdown.run("b")]);
    expect(calls).toBe(1);
  });
});
