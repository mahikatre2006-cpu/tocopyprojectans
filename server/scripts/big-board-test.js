/* eslint-disable no-console -- a command-line tool exists to print its result */
// Usage:  npm run bigboard -w server -- [--elements 5000] [--joins 10] [--points 200]
//
// Big-board test (PRD M14-06, M10-03). Fills a board in the TEST database with a realistic mix of
// strokes, notes and rectangles, starts the real server as a separate process, then opens the board
// over a real socket several times and times how long it takes until EVERY element has arrived
// (including the follow-up chunks of a big board). It also reports how much data that is, and how
// much smaller the same data would be if it were compressed.
import { spawn } from "node:child_process";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { io as connect } from "socket.io-client";
import { EVENTS } from "@boardly/shared";
import { loadEnv } from "../src/config/env.js";
import { Board, Element, initModels, Membership, User } from "../src/models/index.js";
import { signAccessToken } from "../src/utils/tokens.js";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? Number(args[at + 1]) : fallback;
};
const ELEMENTS = option("elements", 5000);
const JOINS = option("joins", 10);
const POINTS = option("points", 200); // numbers per stroke (x and y alternate): 200 = 100 points
const PORT = option("port", 4101);
const TEST_URI = process.env.MONGODB_TEST_URI;

if (!TEST_URI) {
  console.error("MONGODB_TEST_URI is not set (server/.env).");
  process.exit(2);
}

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

async function startServer() {
  const child = spawn(process.execPath, ["src/index.js"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, PORT: String(PORT), MONGODB_URI: TEST_URI, LOG_LEVEL: "warn" },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`http://localhost:${PORT}/api/health`)).ok) return child;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  child.kill();
  throw new Error("The server did not start.");
}

/** A believable element: mostly hand-drawn strokes of ~100 points, some notes and rectangles. */
function makeElement(i, boardId, userId) {
  const kind = i % 20 < 12 ? "stroke" : i % 20 < 17 ? "note" : "shape";
  const base = {
    boardId,
    id: `big${String(i).padStart(8, "0")}`.padEnd(21, "_"),
    z: i,
    createdBy: userId,
  };
  if (kind === "stroke") {
    const points = Array.from({ length: POINTS }, (_, k) => Math.round((i * 7 + k * 3.7) % 2000));
    return {
      ...base,
      type: "stroke",
      data: { x: 0, y: 0, points, color: "#F1F5F9", width: 3, opacity: 1 },
    };
  }
  if (kind === "note") {
    return {
      ...base,
      type: "note",
      data: {
        x: (i * 13) % 4000,
        y: (i * 7) % 3000,
        w: 200,
        h: 200,
        text: `Idea number ${i}: a short sentence.`,
        color: "#A8EFCF",
        fontSize: 18,
      },
    };
  }
  return {
    ...base,
    type: "shape",
    data: {
      kind: "rect",
      x: (i * 11) % 4000,
      y: (i * 5) % 3000,
      w: 160,
      h: 90,
      stroke: "#4DABF7",
      fill: "#1E293B",
      strokeWidth: 2,
    },
  };
}

/** Open the board once; resolves with { ms, elements, bytes } when the last element has arrived. */
async function openOnce(token, boardId) {
  const socket = connect(`http://localhost:${PORT}`, {
    transports: ["websocket"],
    reconnection: false,
    auth: { token },
  });
  await new Promise((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });
  let bytes = 0;
  socket.io.engine.on(
    "data",
    (data) => (bytes += typeof data === "string" ? data.length : data.byteLength),
  );
  let count = 0;
  let finish;
  const done = new Promise((resolve) => (finish = resolve));
  socket.on(EVENTS.BOARD_SNAPSHOT_CHUNK, (chunk) => {
    count += chunk.elements.length;
    if (chunk.last) finish();
  });
  const started = performance.now();
  const reply = await socket.emitWithAck(EVENTS.BOARD_JOIN, { boardId });
  if (!reply.ok) throw new Error(`could not join: ${reply.code}`);
  count += reply.elements.length;
  if (reply.snapshot?.more) await done;
  const ms = performance.now() - started;
  const firstBytes = JSON.stringify(reply.elements).length;
  socket.close();
  return { ms, elements: count, bytes, firstBytes, firstCount: reply.elements.length };
}

const env = loadEnv({ ...process.env, MONGODB_URI: TEST_URI });
await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
if (!/test/i.test(mongoose.connection.name)) {
  console.error("Refusing to run: the database name does not contain 'test'.");
  process.exit(2);
}
await initModels();

const user = await User.create({
  email: `bigboard-${Date.now().toString(36)}@example.test`,
  passwordHash: "not-a-real-hash",
  displayName: "Big board bot",
});
const board = await Board.create({
  name: "Big board test",
  ownerId: user._id,
  elementCount: ELEMENTS,
});
await Membership.create({ boardId: board._id, userId: user._id, role: "owner" });
const server = await startServer();

try {
  console.log(`Writing ${ELEMENTS} elements...`);
  const docs = Array.from({ length: ELEMENTS }, (_, i) => makeElement(i, board._id, user._id));
  for (let at = 0; at < docs.length; at += 1000)
    await Element.insertMany(docs.slice(at, at + 1000));

  const token = signAccessToken(user, env);
  const boardId = String(board._id);
  await openOnce(token, boardId); // warm-up: the server's first read is slower

  // How long the database alone needs to hand over the board (the floor for any join time).
  const readTimes = [];
  for (let i = 0; i < 3; i += 1) {
    const readStarted = performance.now();
    await Element.find({ boardId: board._id }).sort({ id: 1 }).lean();
    readTimes.push(performance.now() - readStarted);
  }

  const runs = [];
  for (let i = 0; i < JOINS; i += 1) runs.push(await openOnce(token, boardId));

  const times = runs.map((run) => run.ms);
  const sample = JSON.stringify(
    docs.slice(0, 1000).map((d) => ({ id: d.id, type: d.type, z: d.z, rev: 1, data: d.data })),
  );
  const packed = deflateSync(sample).length;
  const wrong = runs.filter((run) => run.elements !== ELEMENTS).length;

  console.log(`\nResult: ${ELEMENTS} elements, ${JOINS} joins`);
  console.log(
    `  time until every element has arrived: p50 ${percentile(times, 50).toFixed(0)} ms, p95 ${percentile(times, 95).toFixed(0)} ms, max ${Math.max(...times).toFixed(0)} ms`,
  );
  console.log(
    `  reading the whole board from the database alone: ${Math.min(...readTimes).toFixed(0)}-${Math.max(...readTimes).toFixed(0)} ms`,
  );
  console.log(
    `  first reply: ${runs[0].firstCount} elements, ${(runs[0].firstBytes / 1024).toFixed(0)} KiB`,
  );
  console.log(`  all data received per join: ${(runs[0].bytes / 1048576).toFixed(1)} MiB`);
  console.log(
    `  1000 elements as text: ${(sample.length / 1024).toFixed(0)} KiB, deflated: ${(packed / 1024).toFixed(0)} KiB (${((packed / sample.length) * 100).toFixed(0)}%)`,
  );
  console.log(`  joins that did not receive all ${ELEMENTS} elements: ${wrong}`);
  console.log(
    "  (the bot and the server share this computer, so the network cost is not included)",
  );
} finally {
  server.kill();
  await Element.deleteMany({ boardId: board._id });
  await Membership.deleteMany({ boardId: board._id });
  await Board.deleteOne({ _id: board._id });
  await User.deleteOne({ _id: user._id });
  await mongoose.disconnect();
}
process.exit(0);
