/* eslint-disable no-console -- a command-line tool exists to print its result */
// Usage:  npm run load -w server -- [--boards 1] [--users 20] [--seconds 300] [--drawers 20] [--stroke-seconds 2]
//
// Load test (PRD M14-05). It starts the real server as a separate process against the TEST database
// (MONGODB_TEST_URI), then connects `boards x users` bots. Every bot moves its pointer like the
// app does (every 40 ms); the "drawers" fraction also draws strokes (a live preview every 50 ms,
// one saved stroke per second). Bots on the same board listen to each other and time how long each
// message took to arrive. The report gives p50 / p95 / p99 per kind of message, plus server CPU and
// memory and how many database operations the run caused.
//
// Caveat printed in the report: the bots run in ONE process on the same computer, so the numbers
// include that process's own load (its event-loop delay is reported so you can judge how much).
import { spawn, execFile } from "node:child_process";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { io as connect } from "socket.io-client";
import { CURSOR_THROTTLE_MS, EVENTS, STROKE_PROGRESS_MS } from "@boardly/shared";
import { loadEnv } from "../src/config/env.js";
import { Board, Element, initModels, Membership, User } from "../src/models/index.js";
import { signAccessToken } from "../src/utils/tokens.js";

const run = promisify(execFile);
dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });

// --- options -------------------------------------------------------------------------------------
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? Number(args[at + 1]) : fallback;
};
const BOARDS = option("boards", 1);
const USERS = option("users", 20);
const SECONDS = option("seconds", 300);
const DRAWERS = option("drawers", USERS); // how many people per board draw (the rest only move a pointer)
const STROKE_SECONDS = option("stroke-seconds", 2); // a drawer finishes (and saves) one stroke this often
const PORT = option("port", 4100);
const TEST_URI = process.env.MONGODB_TEST_URI;

if (!TEST_URI) {
  console.error("MONGODB_TEST_URI is not set (server/.env).");
  process.exit(2);
}

// --- numbers -------------------------------------------------------------------------------------
/** Keeps up to `cap` samples (a fair random sample once there are more) and counts them all. */
function sampler(cap = 200_000) {
  const values = [];
  let seen = 0;
  return {
    add(value) {
      seen += 1;
      if (values.length < cap) values.push(value);
      else {
        const slot = Math.floor(Math.random() * seen);
        if (slot < cap) values[slot] = value;
      }
    },
    get count() {
      return seen;
    },
    percentile(p) {
      if (values.length === 0) return null;
      const sorted = [...values].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
    },
  };
}
const latency = { cursor: sampler(), preview: sampler(), ops: sampler(), ack: sampler() };
const sent = { cursor: 0, preview: 0, ops: 0 };
const received = { cursor: 0, preview: 0, ops: 0 };

// --- the server ----------------------------------------------------------------------------------
async function startServer() {
  const child = spawn(
    process.execPath,
    [...(process.env.LOAD_NODE_ARGS?.split(" ") ?? []), "src/index.js"],
    {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: {
        ...process.env,
        PORT: String(PORT),
        MONGODB_URI: TEST_URI,
        LOG_LEVEL: process.env.LOAD_LOG_LEVEL ?? "warn",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://localhost:${PORT}/api/health`);
      if (res.ok) return child;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  child.kill();
  throw new Error(`The server did not start:\n${output}`);
}

/** Server CPU seconds and memory (MB), read from Windows or Linux without blocking the bots. */
async function processStats(pid) {
  try {
    if (process.platform === "win32") {
      const { stdout } = await run("powershell", [
        "-NoProfile",
        "-Command",
        `$p = Get-Process -Id ${pid}; "$($p.CPU) $($p.WorkingSet64)"`,
      ]);
      const [cpu, ws] = stdout.trim().split(" ").map(Number);
      return { cpuSeconds: cpu, memoryMb: ws / 1048576 };
    }
    const { stdout } = await run("ps", ["-o", "cputime=,rss=", "-p", String(pid)]);
    const [time, rss] = stdout.trim().split(/\s+/);
    const [h, m, s] = time.split(":").map(Number);
    return { cpuSeconds: h * 3600 + m * 60 + s, memoryMb: Number(rss) / 1024 };
  } catch {
    return null;
  }
}

// --- the people ----------------------------------------------------------------------------------
const stamp = Date.now().toString(36);

async function seed(env) {
  const users = await User.insertMany(
    Array.from({ length: BOARDS * USERS }, (_, i) => ({
      email: `load-${stamp}-${i}@example.test`,
      passwordHash: "not-a-real-hash",
      displayName: `Bot ${i}`,
    })),
  );
  const boards = [];
  for (let b = 0; b < BOARDS; b += 1) {
    const people = users.slice(b * USERS, (b + 1) * USERS);
    const board = await Board.create({ name: `Load ${stamp} ${b}`, ownerId: people[0]._id });
    await Membership.insertMany(
      people.map((person, i) => ({
        boardId: board._id,
        userId: person._id,
        role: i === 0 ? "owner" : "editor",
      })),
    );
    boards.push({
      id: String(board._id),
      people: people.map((person) => ({
        id: String(person._id),
        token: signAccessToken(person, env),
      })),
    });
  }
  return { boards, userIds: users.map((u) => u._id), boardIds: boards.map((b) => b.id) };
}

async function removeSeed({ userIds, boardIds }) {
  await Element.deleteMany({ boardId: { $in: boardIds } });
  await Membership.deleteMany({ boardId: { $in: boardIds } });
  await Board.deleteMany({ _id: { $in: boardIds } });
  await User.deleteMany({ _id: { $in: userIds } });
}

/** One bot: joins its board, then behaves like a person for the whole run. */
async function startBot({ boardId, person, index, indexByUserId, drawing }) {
  const socket = connect(`http://localhost:${PORT}`, {
    transports: ["websocket"],
    reconnection: false,
    auth: { token: person.token },
  });
  await new Promise((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });
  const join = await socket.emitWithAck(EVENTS.BOARD_JOIN, { boardId });
  if (!join.ok) throw new Error(`bot ${index} could not join: ${join.code}`);

  socket.on(EVENTS.CURSOR_UPDATE, ({ userId, x }) => {
    const from = indexByUserId.get(userId);
    const at = shared.cursor.get(`${from}:${x}`);
    received.cursor += 1;
    if (at !== undefined) latency.cursor.add(performance.now() - at);
  });
  socket.on(EVENTS.STROKE_PROGRESS, ({ id, seq }) => {
    const at = shared.preview.get(`${id}:${seq}`);
    received.preview += 1;
    if (at !== undefined) latency.preview.add(performance.now() - at);
  });
  socket.on(EVENTS.OPS_APPLIED, ({ ops }) => {
    received.ops += 1;
    for (const op of ops) {
      const at = shared.ops.get(op.id);
      if (at !== undefined) latency.ops.add(performance.now() - at);
    }
  });

  let cursorSeq = 0;
  let strokeNumber = 0;
  let progressSeq = 0;
  const timers = [];
  timers.push(
    every(() => {
      cursorSeq += 1;
      shared.cursor.set(`${index}:${cursorSeq}`, performance.now());
      sent.cursor += 1;
      socket.volatile.emit(EVENTS.CURSOR_MOVE, { boardId, x: cursorSeq, y: index });
    }, CURSOR_THROTTLE_MS),
  );
  if (drawing) {
    let strokeId = `s${index}_${strokeNumber}`.padEnd(8, "_");
    timers.push(
      every(() => {
        progressSeq += 1;
        shared.preview.set(`${strokeId}:${progressSeq}`, performance.now());
        sent.preview += 1;
        socket.volatile.emit(EVENTS.STROKE_PROGRESS, {
          boardId,
          id: strokeId,
          style: { color: "#F1F5F9", width: 3, opacity: 1 },
          pts: [progressSeq, progressSeq, progressSeq + 1, progressSeq + 2],
          seq: progressSeq,
        });
      }, STROKE_PROGRESS_MS),
      every(async () => {
        // one finished stroke per second, saved for real
        const id = strokeId;
        strokeNumber += 1;
        strokeId = `s${index}_${strokeNumber}`.padEnd(8, "_");
        progressSeq = 0;
        const started = performance.now();
        shared.ops.set(id, started);
        sent.ops += 1;
        const reply = await socket
          .timeout(10_000)
          .emitWithAck(EVENTS.OPS_SUBMIT, {
            boardId,
            batchId: `b${index}_${strokeNumber}`,
            ops: [
              {
                opId: `op_${id}`,
                kind: "create",
                id,
                type: "stroke",
                z: strokeNumber,
                data: {
                  x: 0,
                  y: 0,
                  points: Array.from({ length: 40 }, (_, i) => i * 3),
                  color: "#F1F5F9",
                  width: 3,
                  opacity: 1,
                },
              },
            ],
          })
          .catch(() => null);
        if (reply?.ok) latency.ack.add(performance.now() - started);
        else failures.ops += 1;
      }, STROKE_SECONDS * 1000),
    );
  }
  return {
    stop() {
      timers.forEach((stop) => stop());
      socket.close();
    },
  };
}

/**
 * Like setInterval, but each bot starts at a random moment inside the first period, so the bots
 * do not all send in the same instant (real people do not).
 */
function every(callback, ms) {
  let interval;
  const start = setTimeout(() => {
    callback();
    interval = setInterval(callback, ms);
  }, Math.random() * ms);
  return () => {
    clearTimeout(start);
    clearInterval(interval);
  };
}

const shared = { cursor: new Map(), preview: new Map(), ops: new Map() };
const failures = { ops: 0 };

// --- the run -------------------------------------------------------------------------------------
const env = loadEnv({ ...process.env, MONGODB_URI: TEST_URI });
await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 15_000 });
if (!/test/i.test(mongoose.connection.name)) {
  console.error("Refusing to run: the database name does not contain 'test'.");
  process.exit(2);
}
await initModels();
const seeded = await seed(env);
const server = await startServer();
const bots = [];
const samples = [];
let opcountersBefore = null;
const lag = monitorEventLoopDelay({ resolution: 10 });

try {
  opcountersBefore = await mongoose.connection.db
    .admin()
    .serverStatus()
    .then((s) => s.opcounters)
    .catch(() => null);

  console.log(`Joining ${BOARDS * USERS} bots (${BOARDS} board(s) x ${USERS})...`);
  for (const board of seeded.boards) {
    const indexByUserId = new Map(board.people.map((person, i) => [person.id, i]));
    for (const [index, person] of board.people.entries()) {
      bots.push(
        await startBot({
          boardId: board.id,
          person,
          index,
          indexByUserId,
          drawing: index < DRAWERS,
        }),
      );
    }
  }
  console.log(`All joined. Running for ${SECONDS} s...`);

  lag.enable();
  const before = await processStats(server.pid);
  const sampling = every(async () => {
    const now = await processStats(server.pid);
    if (now) samples.push(now);
  }, 10_000);
  const startedAt = Date.now();
  await new Promise((resolve) => setTimeout(resolve, SECONDS * 1000));
  clearInterval(sampling);
  const elapsed = (Date.now() - startedAt) / 1000;
  lag.disable();
  const after = await processStats(server.pid);

  const opcountersAfter = await mongoose.connection.db
    .admin()
    .serverStatus()
    .then((s) => s.opcounters)
    .catch(() => null);

  const ms = (value) => (value === null ? "-" : `${value.toFixed(1)} ms`);
  const row = (name, sampleSet, sentCount, receivedCount) =>
    `  ${name.padEnd(22)} sent ${String(sentCount).padStart(8)}  heard ${String(receivedCount).padStart(9)}  ` +
    `p50 ${ms(sampleSet.percentile(50)).padStart(10)}  p95 ${ms(sampleSet.percentile(95)).padStart(10)}  p99 ${ms(sampleSet.percentile(99)).padStart(10)}`;

  console.log(
    `\nResult: ${BOARDS} board(s) x ${USERS} people, ${DRAWERS} drawing each, ${elapsed.toFixed(0)} s`,
  );
  console.log(row("cursor (volatile)", latency.cursor, sent.cursor, received.cursor));
  console.log(row("stroke preview", latency.preview, sent.preview, received.preview));
  console.log(row("saved change -> peers", latency.ops, sent.ops, received.ops));
  console.log(
    `  ${"saved change -> ack".padEnd(22)} acknowledged ${latency.ack.count} of ${sent.ops}  ` +
      `p50 ${ms(latency.ack.percentile(50))}  p95 ${ms(latency.ack.percentile(95))}  p99 ${ms(latency.ack.percentile(99))}`,
  );
  console.log(`  failed or timed-out saves: ${failures.ops}`);
  if (before && after) {
    const cpuPercent = ((after.cpuSeconds - before.cpuSeconds) / elapsed) * 100;
    const peak = Math.max(after.memoryMb, ...samples.map((s) => s.memoryMb));
    console.log(
      `  server: CPU ${cpuPercent.toFixed(0)}% of one core on average, memory ${before.memoryMb.toFixed(0)} -> ${after.memoryMb.toFixed(0)} MB (peak ${peak.toFixed(0)} MB)`,
    );
  }
  if (opcountersBefore && opcountersAfter) {
    const total = (c) => c.insert + c.query + c.update + c.delete + c.getmore + c.command;
    const writes = (c) => c.insert + c.update + c.delete;
    console.log(
      `  database (whole cluster): ${((total(opcountersAfter) - total(opcountersBefore)) / elapsed).toFixed(1)} ops/s, of which ${((writes(opcountersAfter) - writes(opcountersBefore)) / elapsed).toFixed(1)} writes/s`,
    );
  }
  console.log(
    `  test-bot process: event-loop delay p99 ${(lag.percentile(99) / 1e6).toFixed(1)} ms, max ${(lag.max / 1e6).toFixed(1)} ms (large values mean the bots, not the server, were slow)`,
  );
} finally {
  bots.forEach((bot) => bot.stop());
  server.kill();
  await removeSeed(seeded).catch((err) => console.error("cleanup failed:", err.message));
  await mongoose.disconnect();
}

// Nothing left to wait for; do not let open sockets keep this process alive.
process.exit(0);
