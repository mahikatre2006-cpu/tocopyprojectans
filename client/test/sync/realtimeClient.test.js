import { describe, expect, it, vi } from "vitest";
import { RECONNECT_BACKOFF } from "@boardly/shared";
import { RealtimeClient, backoffDelay } from "../../src/lib/realtime.js";

// A pretend socket.io socket that records what is asked of it and lets a test play the network.
function fakeSocket() {
  const handlers = {};
  let anyHandler = null;
  const socket = {
    connected: false,
    active: true,
    on: (event, fn) => (handlers[event] = fn),
    onAny: (fn) => (anyHandler = fn),
    connect: vi.fn(() => {
      socket.connected = true;
      handlers.connect?.();
    }),
    close: vi.fn(),
    emit: vi.fn(),
    volatile: { emit: vi.fn() },
    timeout: vi.fn(() => ({ emitWithAck: vi.fn(async () => ({ ok: true })) })),
    // test controls
    fire: (event, ...args) => handlers[event]?.(...args),
    serverEvent: (event, payload) => anyHandler?.(event, payload),
  };
  return socket;
}

function setup(options = {}) {
  const socket = fakeSocket();
  const factory = vi.fn(() => socket);
  const timers = [];
  const fakeTimers = {
    set: (fn, ms) => timers.push({ fn, ms }) && timers.length,
    clear: vi.fn(),
  };
  const browserListeners = {};
  const browser = {
    navigator: { onLine: true },
    addEventListener: (name, fn) => (browserListeners[name] = fn),
    removeEventListener: vi.fn(),
  };
  const client = new RealtimeClient({
    url: "http://server",
    getToken: () => "token-1",
    refreshToken: vi.fn(async () => {}),
    socketFactory: factory,
    timers: fakeTimers,
    browser,
    ...options,
  });
  return { client, socket, factory, timers, browser, browserListeners };
}

describe("backoffDelay", () => {
  it("grows from the first delay up to the maximum", () => {
    const middle = () => 0.5; // no jitter
    expect(backoffDelay(0, middle)).toBe(RECONNECT_BACKOFF.initialMs);
    expect(backoffDelay(1, middle)).toBe(RECONNECT_BACKOFF.initialMs * 2);
    expect(backoffDelay(30, middle)).toBe(RECONNECT_BACKOFF.maxMs);
  });

  it("stays within the jitter range", () => {
    const low = backoffDelay(2, () => 0);
    const high = backoffDelay(2, () => 1);
    const base = RECONNECT_BACKOFF.initialMs * RECONNECT_BACKOFF.factor ** 2;
    expect(low).toBe(Math.round(base * (1 - RECONNECT_BACKOFF.jitter)));
    expect(high).toBe(Math.round(base * (1 + RECONNECT_BACKOFF.jitter)));
  });
});

describe("RealtimeClient", () => {
  it("connects with the current access token, read fresh at every attempt", () => {
    let token = "first";
    const { client, factory } = setup({ getToken: () => token });
    client.connect();

    const [url, options] = factory.mock.calls[0];
    expect(url).toBe("http://server");
    const read = () => new Promise((resolve) => options.auth(resolve));
    return read()
      .then((auth) => expect(auth).toEqual({ token: "first" }))
      .then(() => {
        token = "second";
        return read();
      })
      .then((auth) => expect(auth).toEqual({ token: "second" }));
  });

  it("reports its state as the connection comes and goes", () => {
    const { client, socket } = setup();
    const states = [];
    client.on("state", (state) => states.push(state));
    client.connect();

    socket.fire("connect");
    socket.fire("disconnect", "transport close");
    socket.fire("connect");
    expect(states).toEqual(["connected", "reconnecting", "connected"]);
  });

  it("reports offline when the browser says so, and tries again when it is back", () => {
    const { client, socket, browser, browserListeners } = setup();
    const states = [];
    client.on("state", (state) => states.push(state));
    client.connect();
    socket.fire("connect");

    browser.navigator.onLine = false;
    browserListeners.offline();
    expect(states.at(-1)).toBe("offline");

    socket.connected = false;
    browser.navigator.onLine = true;
    browserListeners.online();
    expect(socket.connect).toHaveBeenCalled();
  });

  it("passes every server event on to whoever listens, and lets them stop", () => {
    const { client, socket } = setup();
    client.connect();
    const received = [];
    const stop = client.on("ops:applied", (payload) => received.push(payload));

    socket.serverEvent("ops:applied", { n: 1 });
    socket.serverEvent("cursor:update", { n: 2 }); // nobody listens: harmless
    stop();
    socket.serverEvent("ops:applied", { n: 3 });
    expect(received).toEqual([{ n: 1 }]);
  });

  it("refreshes an expired token and reconnects by itself", async () => {
    const refreshToken = vi.fn(async () => {});
    const { client, socket, timers } = setup({ refreshToken });
    client.connect();
    socket.active = false; // a refusal from the server is final for the library

    await client.handleConnectError({ data: { code: "TOKEN_EXPIRED" } });
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(timers).toHaveLength(1);
    timers[0].fn();
    expect(socket.connect).toHaveBeenCalled();
  });

  it("gives up and says so when the session cannot be recovered", async () => {
    const refreshToken = vi.fn(async () => {
      throw new Error("no session");
    });
    const { client, timers } = setup({ refreshToken });
    client.connect();
    const lost = vi.fn();
    client.on("authLost", lost);

    await client.handleConnectError({ data: { code: "UNAUTHENTICATED" } });
    expect(lost).toHaveBeenCalled();
    expect(timers).toHaveLength(0);
  });

  it("does not interfere when the library is already retrying by itself", async () => {
    const { client, socket, timers } = setup();
    client.connect();
    socket.active = true;
    await client.handleConnectError(new Error("xhr poll error"));
    expect(timers).toHaveLength(0);
  });

  it("reconnects by itself when the server hangs up on purpose", () => {
    const { client, socket, timers } = setup();
    client.connect();
    socket.fire("disconnect", "io server disconnect");
    expect(timers).toHaveLength(1);
    timers[0].fn();
    expect(socket.connect).toHaveBeenCalled();
  });

  it("asks to join and submit with a time limit, and sends previews only while connected", async () => {
    const { client, socket } = setup();
    client.connect();
    await client.joinBoard("b1");
    await client.submitOps("b1", "batch", []);
    expect(socket.timeout).toHaveBeenCalledTimes(2);

    client.sendVolatile("cursor:move", { x: 1 });
    expect(socket.volatile.emit).not.toHaveBeenCalled();
    socket.connected = true;
    client.sendVolatile("cursor:move", { x: 1 });
    expect(socket.volatile.emit).toHaveBeenCalledWith("cursor:move", { x: 1 });
  });

  it("stops everything on close", () => {
    const { client, socket, browser } = setup();
    client.connect();
    client.close();
    expect(socket.close).toHaveBeenCalled();
    expect(browser.removeEventListener).toHaveBeenCalledTimes(2);

    socket.fire("disconnect", "io client disconnect"); // late event after close: ignored
    expect(client.state).not.toBe("reconnecting");
  });
});
