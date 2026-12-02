import http from "node:http";
import jwt from "jsonwebtoken";
import { io as connect } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createSocketServer } from "../src/sockets/index.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { ACCESS_SECRET, testEnv, testLogger } from "./helpers.js";

let server;
let io;
let client;

afterEach(async () => {
  client?.close();
  await new Promise((resolve) => (io ? io.close(resolve) : resolve()));
  io = undefined;
  server = undefined;
});

async function start() {
  const env = testEnv();
  const logger = testLogger(env);
  server = http.createServer(createApp({ env, logger, getDbStatus: () => "up" }));
  io = createSocketServer(server, { env, logger });
  await new Promise((resolve) => server.listen(0, resolve));
  return { port: server.address().port, env };
}

const validToken = (env) => signAccessToken({ _id: "u1", displayName: "Maya" }, env);

/** Resolves with the connect_error (or "connected") for a given auth payload. */
function attempt(port, auth) {
  return new Promise((resolve) => {
    client = connect(`http://localhost:${port}`, {
      transports: ["websocket"],
      reconnection: false,
      auth,
    });
    client.on("connect", () => resolve("connected"));
    client.on("connect_error", (err) => resolve(err));
  });
}

describe("Socket.IO handshake authentication (M1-10)", () => {
  it("accepts a valid access token", async () => {
    const { port, env } = await start();
    expect(await attempt(port, { token: validToken(env) })).toBe("connected");
    expect(client.connected).toBe(true);
  });

  it("refuses a connection without a token (UNAUTHENTICATED)", async () => {
    const { port } = await start();
    const err = await attempt(port, {});
    expect(err.message).toBe("Authentication required.");
    expect(err.data.code).toBe("UNAUTHENTICATED");
    expect(client.connected).toBe(false);
  });

  it("refuses a garbage or forged token", async () => {
    const { port } = await start();
    expect((await attempt(port, { token: "garbage" })).data.code).toBe("UNAUTHENTICATED");
    const forged = jwt.sign({}, "x".repeat(40), { subject: "u1", expiresIn: 60 });
    expect((await attempt(port, { token: forged })).data.code).toBe("UNAUTHENTICATED");
  });

  it("tells the client when the token merely expired so it can refresh and reconnect", async () => {
    const { port } = await start();
    const expired = jwt.sign({}, ACCESS_SECRET, { subject: "u1", expiresIn: -5 });
    expect((await attempt(port, { token: expired })).data.code).toBe("TOKEN_EXPIRED");
  });
});

describe("Socket.IO limits", () => {
  it("drops a connection that sends a message larger than 1 MiB", async () => {
    const { port, env } = await start();
    expect(await attempt(port, { token: validToken(env) })).toBe("connected");

    const closed = new Promise((resolve) => client.on("disconnect", resolve));
    client.emit("ops:submit", { blob: "x".repeat(2 * 1024 * 1024) });
    await expect(closed).resolves.toBeTruthy();
  });
});
