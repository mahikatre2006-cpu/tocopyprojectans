// Recovery test (M10-05): a REAL server process is killed without warning in the middle of a
// session and started again. Everything the server had acknowledged must still be there.
//
// Runs only when MONGODB_TEST_URI is set (server/.env), and only against a database whose name
// contains "test".
import { spawn } from "node:child_process";
import net from "node:net";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { io as connect } from "socket.io-client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { EVENTS } from "@boardly/shared";
import { Board, Element, Membership, User, initModels } from "../src/models/index.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { ACCESS_SECRET, REFRESH_SECRET, testEnv } from "./helpers.js";
import { createNote, id, noteData, pause } from "./liveKit.js";

const TEST_URI = process.env.MONGODB_TEST_URI;
const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));

/** Ask the operating system for a free port. */
const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

describe.skipIf(!TEST_URI)("surviving a hard kill (integration)", () => {
  let port;
  let child = null;
  let output = "";
  let client = null;

  /** Start the real server (src/index.js) against the test database and wait until it is ready. */
  async function startServer() {
    output = "";
    child = spawn(process.execPath, ["src/index.js"], {
      cwd: SERVER_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: String(port),
        MONGODB_URI: TEST_URI,
        JWT_ACCESS_SECRET: ACCESS_SECRET,
        JWT_REFRESH_SECRET: REFRESH_SECRET,
        CLIENT_ORIGIN: "http://localhost:5173",
        LOG_LEVEL: "info",
        BCRYPT_COST: "4",
      },
    });
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));

    for (let i = 0; i < 150; i += 1) {
      try {
        const health = await fetch(`http://localhost:${port}/api/health`).then((res) => res.json());
        if (health.db === "up") return;
      } catch {
        // not listening yet
      }
      await pause(200);
    }
    throw new Error(`The server did not become ready.\n${output}`);
  }

  /** Kill it the hard way: no shutdown hooks, no chance to flush anything. */
  async function killServer() {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGKILL");
    await exited;
    child = null;
  }

  beforeAll(async () => {
    await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
    if (!/test/i.test(mongoose.connection.name)) {
      const name = mongoose.connection.name;
      await mongoose.disconnect();
      throw new Error(`Refusing to run: database "${name}" does not look like a test database.`);
    }
    await initModels();
    port = await freePort();
  });

  afterEach(async () => {
    client?.close();
    client = null;
    if (child) await killServer();
  });

  afterAll(async () => {
    await Promise.all([
      User.deleteMany({}),
      Board.deleteMany({}),
      Membership.deleteMany({}),
      Element.deleteMany({}),
    ]);
    await mongoose.disconnect();
  });

  it("keeps every acknowledged element across a kill and restart, and the browser reconnects by itself", async () => {
    await Promise.all([
      User.deleteMany({}),
      Board.deleteMany({}),
      Membership.deleteMany({}),
      Element.deleteMany({}),
    ]);
    const user = await User.create({
      email: "recovery@example.com",
      passwordHash: "not-a-real-hash",
      displayName: "Rita",
    });
    const board = await Board.create({ name: "Recovery", ownerId: user._id });
    await Membership.create({ boardId: board._id, userId: user._id, role: "owner" });
    const boardId = String(board._id);
    const token = signAccessToken(user, testEnv());

    await startServer();

    // A browser with automatic reconnection, like the real client.
    client = connect(`http://localhost:${port}`, {
      auth: { token },
      transports: ["websocket"],
      reconnectionDelay: 200,
      reconnectionDelayMax: 500,
    });
    const connects = [];
    client.on("connect", () => connects.push(Date.now()));
    await new Promise((resolve) => client.on("connect", resolve));

    expect((await client.emitWithAck(EVENTS.BOARD_JOIN, { boardId })).ok).toBe(true);
    const ack = await client.emitWithAck(EVENTS.OPS_SUBMIT, {
      boardId,
      batchId: "before-kill",
      ops: [
        createNote(id("one"), 1),
        createNote(id("two"), 2, noteData({ text: "second" })),
        { kind: "create", id: id("three"), type: "note", z: 3, data: noteData({ x: 99 }) },
        { kind: "update", id: id("two"), patch: { x: 555 } },
        { kind: "delete", id: id("one") },
      ],
    });
    expect(ack.results.every((result) => result.status === "ok")).toBe(true);

    await killServer(); // the process is gone, mid-session

    // Nothing the server acknowledged was lost.
    const stored = await Element.find({ boardId }).sort({ z: 1 }).lean();
    expect(stored.map((doc) => doc.id)).toEqual([id("two"), id("three")]);
    expect(stored[0]).toMatchObject({ rev: 2, data: { text: "second", x: 555 } });
    expect((await Board.findById(boardId)).elementCount).toBe(2);

    // A new server process; the same browser connection comes back without any help.
    await startServer();
    for (let i = 0; i < 100 && connects.length < 2; i += 1) await pause(100);
    expect(connects.length).toBeGreaterThanOrEqual(2);

    // It opens the board again and sees exactly the saved state; no duplicates, nothing missing.
    const reply = await client.emitWithAck(EVENTS.BOARD_JOIN, { boardId });
    expect(reply.ok).toBe(true);
    expect(reply.elements.map((element) => element.id)).toEqual([id("two"), id("three")]);
    expect(reply.elements[0]).toMatchObject({ rev: 2, data: { text: "second", x: 555 } });

    // ... and can carry on working: the old and new changes live side by side.
    const after = await client.emitWithAck(EVENTS.OPS_SUBMIT, {
      boardId,
      batchId: "after-restart",
      ops: [createNote(id("four"), 4)],
    });
    expect(after.results[0]).toMatchObject({ status: "ok", rev: 1 });
    expect(await Element.countDocuments({ boardId })).toBe(3);
    expect((await Board.findById(boardId)).elementCount).toBe(3);
  });

  it("applies a change twice without harm when the client resends it after a restart", async () => {
    await Promise.all([
      User.deleteMany({}),
      Board.deleteMany({}),
      Membership.deleteMany({}),
      Element.deleteMany({}),
    ]);
    const user = await User.create({
      email: "resend@example.com",
      passwordHash: "not-a-real-hash",
      displayName: "Rex",
    });
    const board = await Board.create({ name: "Resend", ownerId: user._id });
    await Membership.create({ boardId: board._id, userId: user._id, role: "owner" });
    const boardId = String(board._id);
    const token = signAccessToken(user, testEnv());
    await startServer();

    client = connect(`http://localhost:${port}`, {
      auth: { token },
      transports: ["websocket"],
      reconnectionDelay: 200,
      reconnectionDelayMax: 500,
    });
    await new Promise((resolve) => client.on("connect", resolve));
    await client.emitWithAck(EVENTS.BOARD_JOIN, { boardId });
    const batch = { boardId, batchId: "resent", ops: [createNote(id("same"), 1)] };
    expect((await client.emitWithAck(EVENTS.OPS_SUBMIT, batch)).results[0].status).toBe("ok");

    // The answer "got lost": the client never saw it, the server is killed and restarted, and the
    // client sends the very same change again. It must not create a second element.
    await killServer();
    await startServer();
    for (let i = 0; i < 100 && !client.connected; i += 1) await pause(100);
    await client.emitWithAck(EVENTS.BOARD_JOIN, { boardId });
    const again = await client.emitWithAck(EVENTS.OPS_SUBMIT, { ...batch, batchId: "resent-2" });
    expect(again.results[0]).toMatchObject({ status: "ok", rev: 1 });
    expect(await Element.countDocuments({ boardId })).toBe(1);
    expect((await Board.findById(boardId)).elementCount).toBe(1);
  });
});
