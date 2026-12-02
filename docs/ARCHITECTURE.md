# Architecture

How Boardly is put together: the parts, how a request and a drawn line travel through them, and why it
was built this way. For file-by-file guidance see [`CODE_GUIDE.md`](CODE_GUIDE.md); for the data see
[`DATA_MODELS.md`](DATA_MODELS.md), [`API.md`](API.md) and [`REALTIME_EVENTS.md`](REALTIME_EVENTS.md).

## The big picture

```
  Browser (React 19, Vite)                          Server (one Node.js process)                    MongoDB Atlas
 ┌───────────────────────────┐   HTTPS / JSON    ┌───────────────────────────────┐
 │ pages, components         │ ───────────────►  │ Express 5                     │
 │ Zustand stores            │   REST /api/*     │   routes → middleware →       │   Mongoose
 │ Canvas engine (2 canvases)│                   │   controllers → services ───────────────────►  users, boards,
 │ ElementStore + History    │                   │                               │                  memberships, invites,
 │ BoardSync + OpQueue       │  WebSocket        │ Socket.IO (same HTTP server)  │                  refreshtokens, elements
 │ RealtimeClient            │ ◄───────────────► │   boardHandlers, rooms        │
 └───────────────────────────┘   live events     │   elementService (saves)      │
                                                 └───────────────────────────────┘
        shared/ (rules used by BOTH sides: limits, roles, Zod schemas, event names)
```

Three npm workspaces: **`client/`** (the app people use), **`server/`** (API and live connection) and
**`shared/`** (rules that must be identical on both sides, imported once). `e2e/` holds the browser tests.

## Technology choices

| Choice                                     | Why                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| React 19 + Vite                            | Component UI, fast development loop; the canvas itself is plain JavaScript outside React (see below) |
| HTML Canvas (2 layers)                     | Thousands of elements stay smooth; React re-rendering per element would not                          |
| Express 5                                  | Small, well known; async errors reach one error handler                                              |
| Socket.IO                                  | WebSocket with fallback, rooms per board, acknowledgements, automatic reconnection                   |
| MongoDB Atlas + Mongoose                   | Elements are documents of differing shape; Atlas free tier needs no installation (no Docker)         |
| Zod in `shared/`                           | One definition of every rule, used for both the browser's checks and the server's                    |
| JWT access token + rotating refresh cookie | Short-lived token for API and socket; the long-lived secret never touches JavaScript                 |
| Vitest, Supertest, Playwright              | Fast unit tests, real HTTP tests, and real-browser tests of every acceptance criterion               |

## The server

`server/src/` layers, each with one job (details in the code guide):

```
routes/        which URL and method, and which checks run first
middleware/    login, database ready, role on the board, input validation, rate limits
controllers/   read the request, call a service, send the answer (no rules here)
services/      the real rules: "only the owner can delete a board"
models/        the shape of the data in MongoDB
sockets/       the live connection: join, saved changes, previews, cursors, presence
```

Rules that shape the design:

- **The server decides.** Roles come from the database, never from the client. A stranger gets 404 for a
  board (so boards cannot be discovered), a member without the role gets 403.
- **One permission table** (`shared/src/roles.js`) used by the server's checks and the client's buttons.
- **Everything is checked on arrival** with the shared Zod schemas; unknown fields are dropped.
- **Logs never hold secrets**: passwords, tokens and invite codes are redacted.
- **Production refuses to start** with an insecure cookie or origin setting.

### Sign-in and sessions

1. `POST /api/auth/login` returns a 15-minute **access token** (kept only in the browser's memory) and sets
   a **refresh token** in an `httpOnly`, `SameSite=Strict` cookie that is sent only to `/api/auth`.
2. The access token authorises every API call and the socket handshake (`auth: { token }`).
3. When it expires the client calls `POST /api/auth/refresh`. The refresh token is **rotated** (a new one
   replaces it). Presenting an old one again means it was stolen, so the **whole session is revoked**.
4. Only a keyed hash of a refresh token is stored. Only a 401 from refresh means "signed out"; a down
   server or network never signs anyone out.

## Opening a board and drawing on it

```
 A opens a board                                      B is already on it
 ───────────────                                      ──────────────────
 board:join ─────────────► database: member? ──► put A in the room first,
                            then read the board
 ◄── reply: role, elements, people (big boards: more in chunks)
 presence:join ───────────────────────────────────────────────────────────► B sees A

 A draws a stroke
 stroke:progress (volatile, every 50 ms) ─► relay only, never stored ──────► B sees the line grow
 gesture ends → one operation
 ops:submit ──► validate each op ─► tell the room (ops:applied) ──────────► B shows the stroke
                 ─► save to MongoDB (upsert, group commit) ─► ops:ack ◄── A's copy is confirmed
```

Key ideas:

- **Two kinds of messages.** _Saved changes_ (operations) are checked, stored and acknowledged.
  _Previews_ (cursors, a stroke still being drawn, a drag in progress) are volatile: only relayed, never
  stored, and fine to lose.
- **Optimistic UI.** The drawer sees their change instantly. The change goes into an `OpQueue`, is sent
  at once (later ones in 50 ms batches) and removed when the server confirms it. If the server refuses a change for a reason that will not go away (for example the person was demoted), the screen shows a notice and loads the board again, which undoes it; `RATE_LIMITED` and `PERSIST_FAILED` are simply sent again after a short wait.
- **Same order for everyone.** The server handles one board's batches one after another; batches that queue
  up while one is being saved are saved together, so a busy board does not build a queue. Two people editing
  _different_ fields of one element both win; for the _same_ field the last to arrive wins.
- **Safe to repeat.** Creates are upserts, deletes and field updates can be applied twice. If an answer is
  lost, the client sends the change again and nothing is doubled.
- **Revisions.** Every element has a `rev`; clients ignore news older than what they hold.
- **Healing.** After a reconnect, or whenever the server sends `board:resync`, the client loads the board
  again and shows its not-yet-confirmed changes on top, then sends them.
- **Big boards** (5 000+ elements) arrive in chunks of 1 000, so the first part shows quickly.
- **Durability.** An operation is acknowledged only after it is stored. Work acknowledged before a crash is
  still there after a restart; work not yet acknowledged stays in the browser's queue and is sent again.

### The client's drawing engine

The canvas code in `client/src/features/canvas/engine/` is plain JavaScript, separate from React:

- Everything stored uses **world coordinates** on an endless plane; a viewport (pan and zoom) maps to pixels.
- Nothing is painted immediately: changes mark the canvas dirty and one frame is drawn per animation frame.
- A **static** canvas holds the grid and saved elements, an **overlay** canvas holds temporary things (the
  stroke being drawn, selection handles). A spatial index means a redraw looks only at nearby elements.
- Tools (pen, shapes, text, notes, eraser, select, hand) are small classes that turn pointer events into
  **one** `store.apply(...)` call when a gesture ends. Undo and redo work by applying the stored inverse
  through the same call, so they are queued, saved and shown to others like any other edit.

## Failure and safety

| Situation                      | What happens                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------- |
| Network drops                  | "Reconnecting" banner; drawing continues locally; changes are queued (up to 5 000) and sent after  |
| Server killed and restarted    | Clients reconnect on their own (backoff 0.5 to 10 s), reload the board, resend queued changes once |
| Server shuts down normally     | Saves in progress finish and are answered before the sockets close                                 |
| A save fails                   | The sender hears `PERSIST_FAILED`, the room gets `board:resync`; the sender's queue sends it again |
| A person is demoted or removed | Their tools switch (or they are removed from the live session) immediately, no reload              |
| Someone floods the connection  | Per-connection limits; after repeated violations the connection is closed                          |
| A malformed or forged message  | Refused (`VALIDATION`, `FORBIDDEN`, …); the server stays healthy                                   |

The chaos checks and numbers are in [`TESTING.md`](TESTING.md).

## Configuration

Everything configurable is an environment variable in `server/.env` (see `server/.env.example` and
[`SETUP.md`](SETUP.md)): the Atlas connection string, two JWT secrets, the allowed browser origin, cookie
security, token lifetimes. The server validates them at start and refuses to run with a bad setup.
Limits and tuning numbers (throttle times, size limits) are all in `shared/src/constants.js`.

## Scaling and known limits

- One Node process holds all live rooms in memory and sends to all sockets. On a laptop it served 20
  people drawing on one board with live-cursor delay around 17 ms (p95), and 100 boards of 3 people at
  78 to 99 % of one CPU core (`docs/TESTING.md`). Under heavy simultaneous drawing the delay of **saved**
  changes (p95 about 320 ms for one busy board) is higher than the 150 ms target, mostly because of Atlas
  write latency.
- **The path to more:** run several server processes behind a load balancer with sticky sessions and the
  Socket.IO Redis adapter, and move the in-memory rate limiters and presence list to Redis. This is
  documented, **not built**.
- Boards are limited to 20 000 elements and 50 people; opening a board of 5 000 elements takes 3 to 6 seconds
  on the test setup (bound by the speed of the database connection).
- There is no account deletion, no ownership transfer, no board history, and no offline start (the app
  needs a connection to load a board; drawing continues while a connection is briefly lost).
