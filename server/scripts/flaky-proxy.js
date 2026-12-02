/* eslint-disable no-console -- a command-line tool exists to print what it does */
// Usage:  node scripts/flaky-proxy.js --listen 4202 --target 4201 --control 4203
//
// A TCP proxy that sits between a browser and the server so a "bad network" can be switched on
// and off while the app is in use (PRD M14-07). It does not change any bytes, it only delays,
// slows or cuts them.
//
//   GET /ok                      normal network
//   GET /slow?ms=400&kbps=400    "slow 3G": every chunk waits `ms`, and traffic is limited to `kbps`
//   GET /drop                    cut every open connection and refuse new ones (network lost)
//   GET /stats                   how many connections are open
import http from "node:http";
import net from "node:net";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? Number(args[at + 1]) : fallback;
};
const LISTEN = option("listen", 4202);
const TARGET = option("target", 4201);
const CONTROL = option("control", 4203);

let mode = { name: "ok", ms: 0, kbps: 0 };
const open = new Set();

/** Writes to `to` as the current mode allows: after a delay, and no faster than the bandwidth. */
function makeSender(to) {
  let nextFree = 0;
  return (chunk) => {
    if (mode.name !== "slow") {
      to.write(chunk);
      return;
    }
    const now = Date.now();
    const sendAt = Math.max(now + mode.ms, nextFree);
    nextFree = sendAt + (chunk.length * 8) / mode.kbps; // kbps = bits per millisecond
    setTimeout(() => to.writable && to.write(chunk), sendAt - now);
  };
}

net
  .createServer((client) => {
    if (mode.name === "drop") {
      client.destroy();
      return;
    }
    const upstream = net.connect(TARGET, "127.0.0.1");
    open.add(client);
    open.add(upstream);
    const sendUp = makeSender(upstream);
    const sendDown = makeSender(client);
    client.on("data", sendUp);
    upstream.on("data", sendDown);
    const close = () => {
      open.delete(client);
      open.delete(upstream);
      client.destroy();
      upstream.destroy();
    };
    client.on("close", close).on("error", close);
    upstream.on("close", close).on("error", close);
  })
  .listen(LISTEN, () => console.log(`proxy ${LISTEN} -> ${TARGET}, control on ${CONTROL}`));

http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/drop") {
      mode = { name: "drop", ms: 0, kbps: 0 };
      for (const socket of open) socket.destroy();
    } else if (url.pathname === "/slow") {
      mode = {
        name: "slow",
        ms: Number(url.searchParams.get("ms") ?? 400),
        kbps: Number(url.searchParams.get("kbps") ?? 400),
      };
    } else if (url.pathname === "/ok") {
      mode = { name: "ok", ms: 0, kbps: 0 };
    }
    res.end(JSON.stringify({ mode, open: open.size / 2 }));
  })
  .listen(CONTROL);
