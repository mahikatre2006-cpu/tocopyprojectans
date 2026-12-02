// A small kit for integration tests that need a real Socket.IO server and a real database:
// start/stop the server, make users and boards, connect clients that remember what they hear.
import http from "node:http";
import mongoose from "mongoose";
import { io as connect } from "socket.io-client";
import { EVENTS } from "@boardly/shared";
import { createApp } from "../src/app.js";
import { Board, Element, initModels, Membership, User } from "../src/models/index.js";
import { createElementService } from "../src/services/elementService.js";
import { createSocketServer } from "../src/sockets/index.js";
import { createRealtime } from "../src/sockets/realtime.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { testEnv, testLogger } from "./helpers.js";

export const TEST_URI = process.env.MONGODB_TEST_URI;

export const noteData = (overrides = {}) => ({
  x: 10,
  y: 20,
  w: 200,
  h: 200,
  text: "hello",
  color: "#A8EFCF",
  fontSize: 18,
  ...overrides,
});
export const strokeData = (points = [0, 0, 10, 10, 20, 5]) => ({
  x: 0,
  y: 0,
  points,
  color: "#F1F5F9",
  width: 3,
  opacity: 1,
});
export const createNote = (id, z = 1, data = noteData()) => ({
  opId: `op_${id}`,
  kind: "create",
  id,
  type: "note",
  z,
  data,
});
/** An element id of the valid length made from a name. */
export const id = (name) => `${name}`.padEnd(8, "_");
export const pause = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Start a kit. Call from beforeAll; `kit.stop()` from afterAll.
 *   snapshotLimits   { threshold, chunkSize } to make "big boards" small enough to test
 *   wrapService      (service) => service, to slow down or spy on the element service
 */
export async function startKit({ snapshotLimits, wrapService } = {}) {
  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
  if (!/test/i.test(mongoose.connection.name)) {
    const name = mongoose.connection.name;
    await mongoose.disconnect();
    throw new Error(`Refusing to run: database "${name}" does not look like a test database.`);
  }
  await initModels();

  const env = testEnv();
  const logger = testLogger(env);
  const realtime = createRealtime({ logger });
  const baseService = createElementService({ logger });
  const elementService = wrapService ? wrapService(baseService) : baseService;
  const app = createApp({ env, logger, getDbStatus: () => "up", realtime });
  const server = http.createServer(app);
  const io = createSocketServer(server, { env, logger, realtime, elementService, snapshotLimits });
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  let counter = 0;
  let clients = [];

  const kit = {
    env,
    realtime,
    elementService,
    baseService,
    port,

    async reset() {
      await Promise.all([
        User.deleteMany({}),
        Board.deleteMany({}),
        Membership.deleteMany({}),
        Element.deleteMany({}),
      ]);
    },

    closeClients() {
      clients.forEach((client) => client.close());
      clients = [];
    },

    async stop() {
      kit.closeClients();
      await new Promise((resolve) => io.close(resolve));
      await mongoose.disconnect();
    },

    async newUser(name = "User") {
      counter += 1;
      const user = await User.create({
        email: `kit${counter}-${Date.now()}@example.com`,
        passwordHash: "not-a-real-hash",
        displayName: name,
      });
      return { id: String(user._id), token: signAccessToken(user, env) };
    },

    async newBoard(owner, members = {}) {
      const board = await Board.create({ name: "Kit board", ownerId: owner.id });
      await Membership.create({ boardId: board._id, userId: owner.id, role: "owner" });
      for (const [userId, role] of Object.entries(members)) {
        await Membership.create({ boardId: board._id, userId, role });
      }
      return String(board._id);
    },

    /** A connected client that remembers every event it receives (client.events). */
    async connectAs(user, options = {}) {
      const client = connect(`http://localhost:${port}`, {
        transports: ["websocket"],
        reconnection: false,
        auth: { token: user.token },
        ...options,
      });
      clients.push(client);
      client.events = [];
      client.onAny((event, payload) => client.events.push({ event, payload }));
      await new Promise((resolve, reject) => {
        client.on("connect", resolve);
        client.on("connect_error", reject);
      });
      return client;
    },
  };
  return kit;
}

export const join = (client, boardId) => client.emitWithAck(EVENTS.BOARD_JOIN, { boardId });
export const submit = (client, boardId, ops, batchId = "batch1") =>
  client.emitWithAck(EVENTS.OPS_SUBMIT, { boardId, batchId, ops });
export const eventsOf = (client, name) =>
  client.events.filter((entry) => entry.event === name).map((entry) => entry.payload);

/** Wait until `client` has received `count` events with this name. */
export async function waitFor(client, name, count = 1) {
  for (let i = 0; i < 150; i += 1) {
    if (eventsOf(client, name).length >= count) return eventsOf(client, name);
    await pause(20);
  }
  throw new Error(`Timed out waiting for "${name}"`);
}
