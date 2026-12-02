# Boardly: full context for Claude

Boardly is a real-time collaborative whiteboard (MERN + Socket.IO + HTML canvas). **This file is the hand-over:
it contains everything a new Claude chat or account needs to continue the project.** Claude Code reads it
automatically when opened in this folder. Previous chats' private memory does not transfer, so everything
that mattered is written here and in `docs/`. Details live in `docs/`; this file is the map and the rules.

## 1. About the owner and how to work with them

- The owner is a college student building Boardly as a **group project (4 people)**. Until now one person
  drove the work with Claude, module by module, from the spec in `Boardly_PRD.md`.
- Wants **plain-English explanations**, honest status ("what is verified, what is not"), and short direct
  answers to short questions. When they say "just tell me / don't run any command", answer in text only.
- Gives time estimates a place: when asked "how long", answer with minutes per step.
- Starts a module only by saying **"start Mx"**. Do not begin the next module on your own.
- Appreciates being told when something they asked for is not a good idea (see section 9).
- Works on Windows 11. Dev servers on **4000 (API) and 5173 (client)** are the owner's: never stop them.

## 2. Read first

- `README.md` (status table, commands) and `docs/CODE_GUIDE.md` (how the code is organised).
- `Boardly_PRD.md` is the spec, module by module (M0 to M17). Every module has an "Implementation status"
  block with what was verified and what was **not**. Update it when you finish a module.
- `docs/ARCHITECTURE.md`, `DATA_MODELS.md`, `API.md`, `REALTIME_EVENTS.md`, `TESTING.md`, `SETUP.md`,
  `DEMO_SCRIPT.md`, `STATUS_NOTE.md`, `DEFINITION_OF_DONE.md`, and `docs/Boardly_Project_Summary.pdf` (a 5-page summary).
- `server/test/docs.test.js` fails if a route, socket event, reject reason, model field or index exists in the
  code but is missing from its doc page: update the page in the same change.

## 3. Layout and commands

```
client/   React 19 + Vite app (pages, components, features/canvas engine, lib, store) and the landing page in src/landing/
server/   Express 5 API + Socket.IO (routes, middleware, controllers, services, models, sockets, tools, scripts)
shared/   Rules used by both sides: constants, roles, Zod schemas, event names
e2e/      Playwright real-browser tests (AC-01..AC-15, demo seed, landing page)
docs/     Documentation
```

| Command                                     | What it does                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run dev`                               | Server (port 4000) and client (port 5173)                                             |
| `npm run check`                             | Lint + formatting + all unit and database tests. **Run before calling anything done** |
| `npm run test:e2e` / `test:all`             | Real-browser tests (own server 4300 + client 5190, test DB) / check + e2e             |
| `npm run test:coverage`                     | Coverage with a 70 % gate                                                             |
| `npm run seed`                              | Demo accounts + filled board (uses `MONGODB_URI`, i.e. the dev DB)                    |
| `npm run scan:secrets`                      | Secret-looking text in the source                                                     |
| `npm run load -w server -- ...`, `bigboard` | Load test, big-board test                                                             |

Environment: `server/.env` (git-ignored) needs `MONGODB_URI` (Atlas), `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`
(different, 32+ chars) and optionally `MONGODB_TEST_URI` (database name must contain "test"). See `docs/SETUP.md`.
The new machine's IP must be in Atlas "Network Access". Node 20.19+ and Google Chrome (for e2e) are needed.

## 4. Standing rules from the owner

- **No Docker, no CI.** MongoDB is **Atlas only**. Credentials only in git-ignored `server/.env`.
  The test database name must contain "test" (tests and `e2e/` refuse to run otherwise).
- **Never print or paste secrets** (connection strings, JWT secrets, tokens). A tool error once echoed the
  Atlas URI into a chat: avoid commands that can print `server/.env` values (e.g. parsing the URI with `new URL`).
- **Finish each module with:** `npm run check` green, a real-browser check against Atlas, cleanup of throwaway
  data (only `@example.test` accounts, never other users), docs and PRD status updated, and an honest
  "not verified" list.
- **Keep code easy to read** (plain comments, small files, match the surrounding style) without weakening
  security or validation. Mutation-check important tests (break the code, confirm a test fails).
- UI stays plain until M17. The landing page (`/`) is the only styled page; do not touch other pages unless asked.
- Ask before destructive Atlas actions (e.g. deleting old test data).

## 5. What has been built (all verified unless noted)

| Module     | What it delivered                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| M0-M4      | Tooling; accounts and login (15-min access token + rotating refresh cookie); boards; invites with roles; dashboard              |
| M5-M7      | Canvas engine (world/screen coordinates, two canvases, spatial index); tools (pen, shapes, text, eraser, select); sticky notes  |
| M8-M10     | Live sync (saved changes + volatile previews), cursors and presence, saving with crash/reconnect recovery, big boards in chunks |
| M11-M12    | Per-person undo/redo; PNG export                                                                                                |
| M13        | App shell, keyboard model, outline panel for screen readers, error pages, tablet layout                                         |
| M14        | Security audit, load/big-board/chaos tests, fixes (below)                                                                       |
| M15        | 15 acceptance criteria as Playwright tests, coverage gates (70 %), Definition of Done                                           |
| M16        | Docs set, `npm run seed`, docs-drift test                                                                                       |
| M17 (part) | The public landing page at `/` (see section 6)                                                                                  |

Key fixes and decisions made along the way (do not undo them):

- **Group commit** in `server/src/services/elementService.js` (`applyOps` / `applyGroup`): saves for one board run in
  order, and batches that queue up while one is being written are saved together. Without it, 20 people drawing on
  one board built a queue that never emptied.
- **Socket.IO `perMessageDeflate` is off**: with it on, most volatile cursor/preview messages were dropped under load.
- Invite codes were leaking into request/error logs: now redacted (`server/src/utils/redactUrl.js`).
- Production refuses to start with an insecure cookie/origin or a loosened rate limit (`config/env.js`).
- `RATE_LIMIT_MULTIPLIER` exists only so one machine can run many e2e logins; production refuses anything but 1.
- Mongoose `new: true` replaced by `returnDocument: "after"`; `npm audit` fixed to 0.

## 6. The landing page

> **Update 24 Nov 2026:** the page now lives in `client/src/home/` (the old `client/src/landing/` hsmkrt-style version is deleted from the working tree but still in git history) and was redone in the style of maximatherapy.com (colours, fonts replaced by free Anton/Nunito, hero wheel, stacked cards, sticker headline, morphing button, giant letters). All words and drawings are Boardly's own. Tests: `client/test/home/content.test.js`, `e2e/tests/home.spec.js`. The older text below describes the previous version.

- Lives in `client/src/landing/` (loaded only at `/`, own `landing.css` scoped under `.lp`). Route `/` lazy-loads it.
- **Style is inspired by hsmkrt1996.com** at the owner's request (cream paper, ink, blue/yellow/pink/peach, tall
  condensed capitals in the free Six Caps font, circles, circle wipes, scattered cards). It is an original
  implementation with Boardly's own words and drawings, not a copy of that site's code, text or images; the footer
  credits the inspiration. It deliberately does **not** follow `docs/DESIGN.md` (the older "Space" dark design).
- Parts: opening counter + curtain (once per session), hero with a throwable card (GSAP Draggable + Inertia), right-edge
  menu strip, pinned 4-slide showcase with circle wipes and a morphing blob that holds small animations, draggable
  feature cards, a scroll-speed marquee, steps, a pink closing section with a magnetic button, footer.
- Libraries: GSAP (ScrollTrigger, Draggable, Inertia, DrawSVG, MotionPath), Lenis, lucide-react.
- Reduced motion: no loader, no pinning, no smooth scroll, everything simply stacked. Touch: no card dragging.
- Tests: `client/test/landing/content.test.js` (words, icons, WCAG contrast) and `e2e/tests/landing.spec.js`
  (loader, throwing the card, menu, signed-in state, axe, reduced motion, phone width).
- Not verified: smoothness on slow tablets, Safari/Firefox look, Lighthouse/LCP.

> **Update 26 Nov 2026 (pages and board):** other pages use `client/src/styles/pages.css` (body class `pg`); the board chrome uses
> `client/src/styles/board.css` (body class `bd`), a floating-panel layout on desktop (>= 1024 px), the old stacked layout on
> tablet/phone. The canvas has a personal white/black mode (`features/canvas/canvasMode.js`, `engine/theme.js`: `setCanvasMode`, `ink()`;
> the saved colour `#F1F5F9` is the "default ink" and is painted black on the white workspace, nothing saved changes). The Select tool
> pans when dragging empty space. e2e canvas coordinates start 180/150 px inside the canvas (`INSET` in `e2e/helpers.js`) so tests
> never draw under floating panels; `signIn` sets the black workspace for the old tests. Git here has `core.autocrlf=true` and CRLF
> blobs: do not run `prettier --write` over whole folders (it rewrites line endings).

> **Update 27 Nov 2026 (ordinary pages redone):** log in, register, boards, profile, join, error pages and their dialogs
> were redesigned in the home page's style (`client/src/styles/pages.css`, colour field per page via `<body data-pg>` set in
> `AppLayout.jsx`; new `PageNav.jsx` top bar with Boards / Profile / Log out, `AuthShell.jsx` for log in and register).
> Log out and Profile now live only in that bar. The board page and the home page are untouched by it.

> **Update 27 Nov 2026 (board redone):** the board chrome (`client/src/styles/board.css`) now matches the home page: Anton board name,
> Manrope, pill buttons, yellow = "on", cream page + white canvas (light) or deep navy page + ink-blue canvas `#101A5C` (dark,
> painted in `engine/theme.js`). Phones/tablets: canvas first, tool bar at the bottom, the Style panel closed until opened.
> Board "loading / not found" states use `.board-notice`. Behaviour, tools and markup roles are unchanged.

## 7. Design that matters

- **The server decides.** Roles come from the database; strangers get 404 for a board, wrong role gets 403.
  Everything is validated with the shared Zod schemas on arrival; unknown fields are dropped.
- Two kinds of live messages: **saved changes** (checked, stored, acknowledged) and **previews** (cursors, strokes
  being drawn; volatile, never stored). Saving is repeatable (upserts), so retries never duplicate.
- Opening a board puts the person in the room first, then reads it; big boards (5 000+) arrive in chunks of 1 000.
- Only a 401 on refresh means "signed out"; a down server or network shows `unavailable`.

## 8. Gotchas (learned the hard way)

- **Windows:** `python3` is a Store stub that hangs (use Node). In the Bash tool, apostrophes or backticks inside
  `node -e "..."` or heredocs break (and can hang): write a file with the Write tool, or use the Edit tool.
  A `sleep` in the foreground is blocked; use background commands and wait for the notification.
- Integration tests share one test DB and wipe it: never run them at the same time as a load test or e2e run.
- **React StrictMode runs effects twice** in development: GSAP timeline callbacks of a torn-down run must be
  guarded (the `alive` flag in `client/src/landing/Loader.jsx`).
- In `landing.css` the reset rules are zero-specificity (`:where(.lp)`), otherwise they beat single-class rules.
  Two animations must not write the same property of one element (the later one overwrites start values).
- Key handlers on the board act only when the board itself is the event target (keeps Tab working on inner buttons).
- Volatile messages are dropped when a socket is busy; when simulating many peers, give each its own jittered timer.
- A half-removed M17 attempt once left dangling imports (`styles/tokens.css`, `landing/*`): if the client suddenly
  fails to build, run a build and look for unresolved imports before anything else.
- The browser pane in the desktop app throttles animation frames, so FPS could not be measured there.

## 9. The group project (important context)

- This is a **4-person college project**; the college wants to see each member's commits. The owner asked for a
  plan to fake the history (clone, delete `.git`, commit files later). **That was declined**: a fabricated history
  is academic misconduct and easy to detect. **Never help backdate or fabricate commits or contribution records.**
- The honest plan agreed in chat: create one GitHub repo now, add the 3 friends as collaborators, work through
  issues, branches and reviewed pull requests, and be upfront in the presentation that the base was built with AI
  assistance (check the college's AI-use rules). Real commits from now on are completely valid.
- Suggested real tasks that are still open, one per person:
  1. **Frontend:** finish M17 (tokens, base components, restyle Login/Dashboard/Board to match the landing page).
  2. **QA:** the manual test pass (tablet, Safari, Firefox, phone network), log bugs, fix small ones.
  3. **Docs/demo:** record the demo video from `docs/DEMO_SCRIPT.md`, follow `SETUP.md` on a clean machine, run the 3-person usability test.
  4. **Backend/performance:** the missed targets in `docs/TESTING.md`; deploy the server near Atlas; measure FPS and Lighthouse.
  5. **Owner:** integration, review, keep status docs honest.
- Every member should be able to explain their part (read `docs/CODE_GUIDE.md` and `docs/ARCHITECTURE.md`).
  Offered but not yet written: an issue list with acceptance criteria, a one-page branching/PR guide, honest slide text.

## 10. Current status (28 Oct 2026) and what is next

- **Checks:** `npm run check` green (client 571, server 434, shared 99), e2e 23/23, `npm audit` 0.
- **Not done:** the rest of M17 (tokens/base components/`/_design` showcase, restyling other pages,
  `DESIGN_PATTERNS.md`); the M13 leftovers moved to M17 (Menu, Tabs, Tooltip, Avatar, Badge components; Safari/iPad/Android
  pass; 3-person usability test; Lighthouse + contrast audit; outline "by author"; re-check session-expired dialog focus
  by eye); demo videos; an independent SETUP.md run; deleting old M13 test data in Atlas
  (users matching `^e2e-(a|b|p\d)-[0-9a-z]{6}@example\.test$`, boards "Export Test: Café & Crème" and "Empty one"; needs the owner's yes);
  `npm run seed` has never been run on the owner's dev database.
- **Known target misses** (details in `docs/TESTING.md`): saved-change delay p95 ~324 ms with 20 people (target 150),
  ~1 s with 100 boards; opening a 5 000-element board 3 to 6 s (target 3, bound by Atlas download speed on the test setup);
  100 boards at the edge of one Node process. Cause: free-tier Atlas write latency and everything on one laptop.
  FPS and Lighthouse not measured.
- **Likely next request:** "start M17" for the rest of the design system (the owner may supply a new `DESIGN.md` or a
  reference site), or the team-workflow documents from section 9.

## 11. Before pushing to GitHub

Never commit `server/.env`. Run `git status` and `npm run scan:secrets` first (the root `.gitignore` already skips
`.env`, `node_modules`, `dist`, `coverage`, `e2e/results`). The Atlas database password was exposed once in a tool error
during development: **rotate it** in Atlas and update `server/.env`. There is no Git history yet (the project was built
in a plain folder); the first commit should be made by the owner.
