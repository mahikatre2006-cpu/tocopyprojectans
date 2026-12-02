# Testing and verification report

This file records **what was measured, how, and what missed its target**. Numbers are real runs on the
developer's Windows laptop against a MongoDB Atlas shared cluster, with the test bots and the server on
the same machine. Treat them as "what this setup can do", not as a production benchmark.

Last full run of `npm run check`: lint, formatting and all tests green (client 571, server 434, shared 99), and `npm run test:e2e`: 23 of 23 tests pass (AC-01 to AC-15, the demo seed, and 7 landing page tests).

## How to run things

| What                           | Command                                                         |
| ------------------------------ | --------------------------------------------------------------- |
| Everything (lint + tests)      | `npm run check`                                                 |
| End-to-end (real browser)      | `npm run test:e2e`                                              |
| Check + end-to-end together    | `npm run test:all`                                              |
| Coverage report and gates      | `npm run test:coverage`                                         |
| Secret scan                    | `npm run scan:secrets`                                          |
| Dependency audit               | `npm audit` (0 vulnerabilities at the end of M14)               |
| Load test                      | `npm run load -w server -- --boards 1 --users 20 --seconds 300` |
| Big board test                 | `npm run bigboard -w server -- --elements 5000 [--points 60]`   |
| Check one board's data         | `npm run verify:board -- <boardId>`                             |
| Bad network for a real browser | `node server/scripts/flaky-proxy.js` (see "Chaos checks")       |

Database tests need `MONGODB_TEST_URI` in `server/.env`; the database name must contain "test". They
share one test database, so **never run them at the same time as a load test**.

## Strategy (M15)

| Level              | Tooling                                     | Where                                                                                                                                                                                         |
| ------------------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit               | Vitest                                      | `client/test`, `server/test/*.test.js`, `shared/test` (geometry, hit test, simplify, viewport, throttle, op queue, history, schemas, role matrix, invite codes, token bucket, password rules) |
| API integration    | Supertest + the Atlas test database         | `server/test/*.http.test.js`, `*.int.test.js` (auth, boards, invites, members, the authorisation matrix)                                                                                      |
| Socket integration | `socket.io-client` bots + the test database | `realtime`, `persistence`, `recovery`, `socketAbuse` tests (join, ops, previews, presence, roles, reconnect, retries)                                                                         |
| End-to-end         | Playwright, real Chrome, 2-3 windows        | `e2e/tests` (AC-01 to AC-15, below)                                                                                                                                                           |
| Accessibility      | axe-core in Vitest                          | `client/test/a11y`                                                                                                                                                                            |
| Manual             | checklist                                   | "Manual test plan" below                                                                                                                                                                      |

The database tests wipe the test database; the end-to-end run uses the same test database but only
creates and removes `e2e-...@example.test` users. `npm run test:e2e` starts its own server (port 4300)
and client (port 5190), so it never touches the development servers on 4000 and 5173. It needs Chrome
installed (it uses it; no browser download).

### Acceptance criteria as executable tests (`e2e/tests`)

| AC    | Test                                                          | What it checks (in a real browser)                                                                                                                         |
| ----- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01 | `ac01-ac02.spec.js`                                           | Owner makes editor and viewer links in the Share window; one person joins as editor (tools on), one as viewer (tools off); a made-up code is refused       |
| AC-02 | `ac01-ac02.spec.js`                                           | A draws, B sees the stroke without reload; both lists and the database agree                                                                               |
| AC-03 | `ac03-ac04.spec.js`                                           | A adds a note with text and drags it; the database has the new position; B's canvas shows it there (pixel check) and not at the old place                  |
| AC-04 | `ac03-ac04.spec.js`                                           | B and C see A's cursor with A's name while A moves, it follows, and it disappears when A leaves                                                            |
| AC-05 | `ac05-ac06.spec.js`                                           | A closes the browser completely, signs in again, opens the board from the dashboard: same list, same stored data                                           |
| AC-06 | `ac05-ac06.spec.js`                                           | Viewer: tools disabled, shortcuts and dragging do nothing, a forged `ops:submit` gets `FORBIDDEN`, nothing changes anywhere                                |
| AC-07 | `ac07-ac11.spec.js`                                           | Creating a board makes the creator Owner with Share/Rename/Delete; an editor does not see them                                                             |
| AC-08 | `ac07-ac11.spec.js`                                           | Pen, rectangle, ellipse, line, arrow, text, a palette colour and the eraser each give the right stored element; the eraser removes only the touched stroke |
| AC-09 | `ac07-ac11.spec.js`                                           | Three strokes, undo twice, redo once: two remain plus the other person's stroke, for everybody                                                             |
| AC-10 | `ac07-ac11.spec.js`                                           | Two owned boards and one joined board are listed with roles; the Owned/Joined/All filters work                                                             |
| AC-11 | `ac07-ac11.spec.js`                                           | Export downloads a real PNG (signature, size) for a board with content                                                                                     |
| AC-12 | `ac12-ac15.spec.js` (and the route audit, socket abuse tests) | No token / bad token / stranger / viewer are refused over REST and sockets and nothing changes                                                             |
| AC-13 | `ac12-ac15.spec.js`                                           | After B's work was acknowledged, B's connection is cut and the window closed: A and the database keep it; B finds it on return                             |
| AC-14 | `ac12-ac15.spec.js`                                           | The server is killed and restarted: both reconnect without reload; work drawn while it was down is saved exactly once                                      |
| AC-15 | `ac12-ac15.spec.js`                                           | The owner makes a viewer an editor and back from the People list; the viewer's tools switch at once, no reload                                             |

Mutation checks done on the end-to-end tests: with the server's role check disabled, AC-06 fails; with
the server no longer telling other people about changes, AC-02 fails.

What these tests do **not** prove: AC-11 checks that the file is a valid PNG of a sensible size, not
its pixels. The export draws only the board elements by design, but no test inspects the image for
missing cursors or handles; AC-04 colours are not compared; all runs use Chrome only.

## Coverage (M15-06)

`npm run test:coverage` fails below 70 % (lines, statements, functions, branches).

| Area                                                                 | Lines  | Branches | Gate |
| -------------------------------------------------------------------- | ------ | -------- | ---- |
| Server services and middleware (`src/services`, `src/middleware`)    | 98.1 % | 87.5 %   | 70 % |
| Client non-UI code (`src/**/*.js`: lib, engine, tools, sync, stores) | 88.7 % | 84.5 %   | 70 % |

Components (`.jsx`) are not in the client number; they are covered by the axe tests and the
end-to-end tests.

## Security checks (M14-01 to M14-04, AC-12)

| Check                     | Result                                                                                                                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route authorisation audit | Every route except `GET /api/health` and `POST /api/auth/register\|login\|refresh\|logout` needs a login; the 7 owner-only board routes refuse non-owners. 13 tests (`routeAudit.http.test.js`).                                 |
| Socket abuse              | No token, non-member, viewer, removed member, role downgrade, oversize payload, malformed ops, wrong-board ops, and a message flood are all refused; the server stays healthy. 17 tests (`socketAbuse.int.test.js`).             |
| Secrets                   | `npm run scan:secrets` is clean; `.env` files are git-ignored; production refuses to start without `COOKIE_SECURE=true` and an https `CLIENT_ORIGIN`; a log test proves passwords, tokens and invite codes never reach the logs. |
| Found and fixed           | Invite codes appeared in request and error logs (`/invites/<code>`). They are now written as `/invites/[code]`.                                                                                                                  |
| Dependency audit          | `npm audit` shows 0 vulnerabilities (after `npm audit fix`: `ip-address`, `shell-quote` via `concurrently`, `vite`).                                                                                                             |
| Client bundle             | **Not checked** for secret names in the build output.                                                                                                                                                                            |

## Indexes (M14-08, NFR-02)

`indexes.int.test.js` seeds 200 users, 200 boards, 400 memberships and 6 000 elements, then runs MongoDB
`explain` on 11 hot queries (membership check, open a board, batch lookup, dashboard list, login, refresh,
invite redeem, members, invites, token family, boards by owner). All use an index (IXSCAN / id lookup),
none a collection scan; the dashboard query examines at most 5 documents.

## Live latency (M14-05, NFR-01)

Method: `scripts/load-test.js` starts the real server as a separate process and joins bots over real
sockets. Each bot moves its cursor every 40 ms and sends stroke previews every 50 ms (the real client's
maximum rates), and every drawer saves one finished stroke every 2 s. "Saved change -> peers" is the time
from sending a change until another bot receives it.

### Scenario A: 20 people on one board, all drawing, 5 minutes

| Measure                     | Result (p50 / p95 / p99)        | Target (PRD §14)        | Met?   |
| --------------------------- | ------------------------------- | ----------------------- | ------ |
| Cursor relay                | 3.9 / 16.9 / 29.9 ms            | p95 ≤ 100 ms            | yes    |
| Stroke preview relay        | 4.1 / 18.1 / 30.8 ms            | p95 ≤ 150, p99 ≤ 300 ms | yes    |
| Saved change reaching peers | 66.9 / 324 / 490 ms             | p95 ≤ 150, p99 ≤ 300 ms | **no** |
| Saved change acknowledged   | 102 / 386 / 597 ms              | (none set)              | -      |
| Saves failed or lost        | 0 of 3 038                      | 0                       | yes    |
| Server                      | 32 % of one core, 138 -> 222 MB | -                       | -      |

Why the saved-change tail misses: each save is several round trips to Atlas, and the Atlas shared tier
has write spikes (a single writer sees p95 about 200 ms). Batches for one board are written one after the
other, so a spike delays everything behind it. This setup also shares one machine between the server and
the bots.

**Fix made in M14 (group commit).** Before it, 20 people drawing made the per-board save queue grow
without end: 340 of 657 saves timed out and the relay p50 was over 11 s (in a 60 s run). Now batches that
arrive while another is being saved are read and written together (`applyOps` in `elementService.js`);
the same run gave 0 failures and a p50 of 130 ms. Group saving keeps each caller's own answer and
`createdBy` (two tests in `persistence.int.test.js`, mutation-checked).

### Scenario B: 100 boards x 3 people (300 connections), one drawer per board

60 s run, after group commit:

| Measure                     | Result (p50 / p95 / p99)        | Target (PRD §14)        | Met?   |
| --------------------------- | ------------------------------- | ----------------------- | ------ |
| Cursor relay                | 9.4 / 32.0 / 62.0 ms            | p95 ≤ 100 ms            | yes    |
| Stroke preview relay        | 7.6 / 28.0 / 54.8 ms            | p95 ≤ 150, p99 ≤ 300 ms | yes    |
| Saved change reaching peers | 180 / 1 007 / 1 248 ms          | p95 ≤ 150, p99 ≤ 300 ms | **no** |
| Saved change acknowledged   | 1 263 / 2 189 / 2 547 ms        | (none set)              | -      |
| Saves failed or lost        | 0 of 7 211                      | 0                       | yes    |
| Server                      | 78 % of one core, 385 -> 387 MB | -                       | -      |

This load is about 120 saves per second across 100 boards (each board is saved one batch at a time), so
Atlas write latency dominates the saved-change numbers; nothing was lost.

Earlier runs of this scenario (before group commit, and noisier) ran the server at 97-99 % of one core: cursor p95 147-227 ms and saved-change p95 1.1-1.8 s. The cursor numbers vary a lot between runs on this laptop (32 ms here against 147-227 ms before), so treat them as a range. A CPU profile showed no single hot spot in our code: about 37 % of the time was spent in socket `writev` calls (sending every cursor and preview packet to every peer), the rest spread over socket.io and the MongoDB driver. The bots move cursors at the maximum rate all the time, which real people do not.

Also measured: 50 boards x 3 (150 connections) used 86 % of one core, cursor p95 128 ms, saved-change p95 324 ms.

**Honest conclusion:** one Node process on this laptop kept all 300 connections alive for 60 s with no lost
saves and live latency inside the targets in the last run, but it used 78-99 % of one core and the
saved-change delay missed its target. So 100 active boards on one instance is **at the edge** of what
this setup can do under worst-case activity (everyone moving a cursor non-stop); typical use sends far
fewer messages. The documented scaling path is a second instance
behind sticky sessions with the Socket.IO Redis adapter (not built).

### Socket compression decision

`perMessageDeflate` was **turned off**. With it on, the server dropped many volatile messages (cursors
and previews are dropped when the connection is busy, and compression made it busy). The raw A/B output
files were not kept; the finding was reproduced several times during M14. A 1 000 element chunk
compresses to 9-14 % of its size, so compressing the big snapshot only would be worth trying later.

## Big board (M14-06, NFR-02)

`npm run bigboard` fills a test board, then opens it over a real socket several times and times how long
until **every** element has arrived (a big board arrives in chunks of 1 000). It also times a plain
database read of the whole board, which is the floor.

| Board                              | Join, all elements (p50 / p95) | Database read alone | Data    | Target                     |
| ---------------------------------- | ------------------------------ | ------------------- | ------- | -------------------------- |
| 5 000 elements, 100-point strokes  | 5.8-6.0 s / 7.1-8.7 s          | 5.9-7.5 s           | 3.3 MiB | p95 ≤ 3 s - **missed**     |
| 5 000 elements, 30-point strokes   | 2.7 s / 3.4 s                  | 2.6-3.3 s           | 1.5 MiB | p95 ≤ 3 s - borderline     |
| 20 000 elements, 100-point strokes | 23.6 s / 24.5 s                | -                   | 13 MiB  | (max size, no time target) |

The join time is almost exactly the time the database needs to hand over the data: Atlas to this laptop
moves about 0.5 MiB/s, so the server code is not the bottleneck here. The first 1 000 elements arrive
first, so the board becomes usable before the rest is loaded. Not measured: the same test from a
cloud-hosted server in the same region as Atlas, and frames per second with 5 000 elements (the browser
pane in this environment throttles animation frames; this needs a real visible browser).

## Chaos checks (M14-07, NFR-04)

Done in a real browser (the app's own client) against an isolated server (separate ports and the test
database), with `server/scripts/flaky-proxy.js` between browser and server to cut or slow the network.
After each step `npm run verify:board` compared what a fresh join receives with what is stored.

| Fault                                                                       | What the app showed                                                      | Result                                            |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- |
| Network dropped, 3 strokes drawn offline                                    | "Reconnecting... You are offline - changes will sync when you reconnect" | After reconnect: 5 drawn, 5 stored, no duplicates |
| "Slow 3G" (400 ms delay, 400 kbps)                                          | stayed connected, "All changes saved"                                    | 8 drawn, 8 stored                                 |
| Server killed with no warning, 2 strokes drawn while down, server restarted | offline banner, then reconnected by itself                               | 10 drawn, 10 stored, count 10                     |

The same kill-and-restart is covered by an automated test (`recovery.int.test.js`: everything the server
acknowledged survives, and a re-sent change is applied only once).

Not done: a real second browser viewing the board during the faults, and a real device on a real mobile
network.

## Manual test plan (M15-05)

Things a script cannot judge, to be done by a person. Tick a line only when someone really did it, and
write who and when. **State on 2026-10-24: not done unless it says so.**

**Tablet pass (iPad or Android tablet, touch)**

- [ ] Toolbar sits at the bottom, buttons are easy to hit (44 px), the bar scrolls sideways
- [ ] Draw with a finger / pen: no page scrolling or bounce while drawing
- [ ] Pinch to zoom and two-finger pan work; zoom buttons work too
- [ ] Add a note and type with the on-screen keyboard; the note stays visible above the keyboard
- [ ] Share dialog and Outline panel are usable as bottom sheets; nothing needs hover

**Browser pass (Safari on Mac or iPad, Firefox, Edge; Chrome is covered by the automated tests)**

- [ ] Sign in, create a board, draw, note, undo/redo, export PNG in each browser
- [ ] Two windows of different browsers see each other's strokes and cursors
- [ ] Export of a big board works in Safari (image size limit)
- [ ] No console errors on the board page

**Keyboard-only pass**

- [x] Sign in, create a board, add a note, type, change its colour, move it with the arrows, share, sign out
      (done in M13, 2026-10-09; see the PRD M13 status block)
- [ ] Repeat after M17 (the design change may change focus order or rings)

**Flaky network pass**

- [x] Network dropped, slow 3G, server killed: nothing lost or doubled (done in M14, 2026-10-24, with
      `server/scripts/flaky-proxy.js`; the same cases run automatically as AC-13 and AC-14)
- [ ] Same on a real phone hotspot with the signal going in and out

**Usability (NFR-05)**

- [ ] Three people who have never seen the app complete "create board, draw, invite, see a friend's
      stroke" in under 3 minutes without help (planned for M17, after the design)

Sign-off: ______________________ Date: ______________

## Not verified

- Frames per second on a 5 000 element board (needs a visible browser; see above).
- Secret names in the built client bundle.
- Safari, iPad and Android, usability test, Lighthouse and contrast audit (moved to M17).
- Scaling past one Node process (Redis adapter is documented, not built).
- Performance numbers from a hosted environment; all numbers above are from one laptop.
- The `mongoose` deprecation warning about the `new` option of `findOneAndUpdate` was seen in test runs and
  not yet fixed.
