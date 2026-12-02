# Boardly

Real-time collaborative whiteboard — draw, add sticky notes and organise ideas together on a shared
canvas. Stack: **MongoDB Atlas · Express · React · Node.js · Socket.IO · HTML5 Canvas · JWT**.

- Product spec: [`Boardly_PRD.md`](Boardly_PRD.md) (module-by-module build manual)
- UI design system: [`docs/DESIGN.md`](docs/DESIGN.md) (followed strictly)
- Setup details: [`docs/SETUP.md`](docs/SETUP.md)
- How the code is organised (start here when reading it): [`docs/CODE_GUIDE.md`](docs/CODE_GUIDE.md)
- Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · data: [`docs/DATA_MODELS.md`](docs/DATA_MODELS.md) · REST: [`docs/API.md`](docs/API.md) · live events: [`docs/REALTIME_EVENTS.md`](docs/REALTIME_EVENTS.md)
- Testing and measured results: [`docs/TESTING.md`](docs/TESTING.md) · demo walk-through: [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) · status: [`docs/STATUS_NOTE.md`](docs/STATUS_NOTE.md)

## Prerequisites

- **Node.js ≥ 20.19** (tested on 24) and npm
- A **MongoDB Atlas** cluster — required since M1 (see `docs/SETUP.md`)

No Docker and no local MongoDB are used.

## Quick start

```bash
npm install
```

Copy the example env files and fill in the Atlas URI and JWT secrets (see `docs/SETUP.md`):

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

On Windows PowerShell: `Copy-Item server/.env.example server/.env` (same for `client`).

Run both apps:

```bash
npm run dev
```

- Client: http://localhost:5173
- Server: http://localhost:4000 — health check at http://localhost:4000/api/health

## Scripts (run from the repo root)

| Script                               | What it does                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `npm run dev`                        | Server (with auto-restart) and client together                                  |
| `npm run dev:server` / `dev:client`  | One app only                                                                    |
| `npm run build`                      | Production build of the client                                                  |
| `npm test`                           | Unit/integration tests in every workspace (Vitest)                              |
| `npm run lint` / `lint:fix`          | ESLint                                                                          |
| `npm run format` / `format:check`    | Prettier                                                                        |
| `npm run check`                      | Lint + format check + tests (run before finishing)                              |
| `npm run test:e2e`                   | Real-browser tests of every acceptance criterion (needs Chrome and the test DB) |
| `npm run test:all` / `test:coverage` | Check + end-to-end / coverage report with a 70 % gate                           |
| `npm run seed`                       | Demo accounts and a ready board for demos (resets only those)                   |
| `npm run verify:board -- <boardId>`  | Check that what people receive equals what is saved (server must be running)    |

## Repository layout

```
boardly/
├─ client/   React 19 + Vite app (pages, components, sections, styles, lib)
├─ server/   Express 5 + Socket.IO API (config, routes, middleware, sockets, utils)
├─ shared/   Constants, roles/permissions and socket event names used by both apps
├─ e2e/      Playwright end-to-end tests (real Chrome, AC-01 to AC-15)
└─ docs/     DESIGN, SETUP, ARCHITECTURE, DATA_MODELS, API, REALTIME_EVENTS, TESTING, DEMO_SCRIPT, STATUS_NOTE, DEFINITION_OF_DONE, CODE_GUIDE
```

## Environment variables

Documented in [`server/.env.example`](server/.env.example) and [`client/.env.example`](client/.env.example).
Real `.env` files are git-ignored; **never commit secrets**. The server validates its environment at
boot and exits with a clear message if something is wrong.

## Status

| Module                           | State                                                             |
| -------------------------------- | ----------------------------------------------------------------- |
| M0 Foundation & tooling          | ✅ done                                                           |
| M1 Authentication & profile      | ✅ done                                                           |
| M2 Board management              | ✅ done                                                           |
| M3 Invites & permissions         | ✅ done                                                           |
| M4 Dashboard                     | ✅ done                                                           |
| M5 Canvas engine                 | ✅ done                                                           |
| M6 Drawing tools                 | ✅ done                                                           |
| M7 Sticky notes                  | ✅ done                                                           |
| M8 Real-time core                | ✅ done                                                           |
| M9 Presence & cursors            | ✅ done                                                           |
| M10 Persistence & recovery       | ✅ done                                                           |
| M11 Undo / redo                  | ✅ done                                                           |
| M12 Export PNG                   | ✅ done                                                           |
| M13 UI/UX shell & accessibility  | ✅ done (look & feel → M17)                                       |
| M14 Security & NFR verification  | ✅ done (some targets missed, see `docs/TESTING.md`)              |
| M15 Testing & QA                 | ✅ done (manual pass still open)                                  |
| M16 Documentation & demo         | ✅ done (videos and a fresh-developer SETUP test are yours to do) |
| M17 Design system & landing page | 🟡 landing page built (other pages keep the plain look)           |
