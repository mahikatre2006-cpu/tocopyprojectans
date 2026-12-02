# Code guide

A short tour of how the code is organised, so you can find things and add new ones the same way.
(For _what_ each feature must do, see [`Boardly_PRD.md`](../Boardly_PRD.md).)

## The three folders

| Folder    | What lives there                                                                      |
| --------- | ------------------------------------------------------------------------------------- |
| `shared/` | Rules used by **both** sides: limits, roles and permissions, validation (Zod) schemas |
| `server/` | The API (Express) and, later, the live connection (Socket.IO). Talks to MongoDB Atlas |
| `client/` | The React app the user sees                                                           |

If a rule must be identical in the browser and on the server (for example "a board name is 1–80
characters"), it goes in `shared/` once and both sides import it.

## How a server request flows

Every API request goes through the same short chain. Each step has one job:

```
request
  → routes/        which URL + method, and which checks run before the handler
  → middleware/    is the user signed in? may they do this? is the input valid?
  → controllers/   read the request, call the service, send the response   (no business rules)
  → services/      the actual rules ("only the owner can delete a board")  (no HTTP knowledge)
  → models/        the shape of the data stored in MongoDB
```

Worked example - `PATCH /api/boards/:boardId` (rename):

1. `routes/boards.js` lists the checks in order: `authenticate` → `requireDb` →
   `requireBoardAccess(BOARD_RENAME)` → `validate(renameBoardSchema)` → `controller.rename`.
2. `middleware/boardAccess.js` looks up the user's membership. Not a member → **404**. A member whose
   role may not rename → **403**. Otherwise it stores the membership on `req.membership`.
3. `controllers/boardController.js` calls `boardService.renameBoard(...)` and sends the result.
4. `services/boardService.js` updates the board in the database.

### Who may do what

There is **one** permission table, in `shared/src/roles.js` (`can(role, action)`). The server's access
check and the client's buttons both use it. To change who may do something, change it there.

### Errors

Services throw `AppError(status, code, message)`. One handler (`middleware/errorHandler.js`) turns every
error into the same JSON shape:

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have permission to do that.",
    "details": []
  }
}
```

The `code` is for programs (the client reacts to it); the `message` is for people.

## Security habits used everywhere

- **Never trust the browser.** The client checks input to be friendly, but the server always checks again.
- **The server decides permissions.** Hiding a button is only a convenience.
- **Strangers get a 404, not a 403**, for boards they are not in - so nobody can tell which boards exist.
- **Secrets only in `server/.env`** (git-ignored). `.env.example` contains placeholders only.
- **Unknown input fields are dropped** by the validation schemas, so a client cannot set things like `ownerId`.
- **Logs never hold secrets.** Passwords and tokens are redacted by the logger; an invite code in a URL is
  replaced with `[code]` by `utils/redactUrl.js` (request logs and the 500 log). `logHygiene.http.test.js` checks it.
- **Production refuses to start** with `COOKIE_SECURE` off or a non-https `CLIENT_ORIGIN` (`config/env.js`).

## Checking security and speed (M14)

| Tool                                 | What it proves                                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `routeAudit.http.test.js`            | Every route needs a login except a short, explained list; every board route checks membership and role     |
| `socketAbuse.int.test.js`            | Bad sockets (no token, non-member, viewer, oversize, malformed, flood) are refused and the server stays up |
| `npm run scan:secrets`               | No secret-looking text in the source tree (`tools/secretScan.js`)                                          |
| `indexes.int.test.js`                | The 11 hottest queries use an index (MongoDB `explain`)                                                    |
| `npm run load -w server -- ...`      | Bots on real sockets: relay latency p50/p95/p99, server CPU and memory                                     |
| `npm run bigboard -w server -- ...`  | Fills a test board, times how long opening it takes, and times the database read alone                     |
| `node server/scripts/flaky-proxy.js` | A proxy that can drop or slow the network while a real browser uses the app (see `docs/TESTING.md`)        |

## Two patterns worth knowing

**"Check, then change" must be ONE database step.** If two requests arrive at the same moment, checking
first and updating afterwards lets both pass the check. So when something has a limit (for example an
invite that may only be used 5 times), the update itself carries the condition:
`Invite.updateOne({ _id, <still usable> }, { $inc: { useCount: 1 } })` - the database lets only one of two
racing requests through. See `useUpOneUse` in `services/inviteService.js`.

**Long lists use a cursor, not page numbers.** The dashboard may list hundreds of boards, so the server
returns 20 at a time plus a `nextCursor` ("continue after THIS board"). Page numbers break when the list
changes between requests (a board opened in the meantime jumps to the top, so "page 2" would skip or
repeat boards). See `services/boardListService.js` and `utils/cursor.js`.

**Live-session hooks (`services/realtime.js`).** When the owner renames a board, changes a role or
removes someone, people who have the board open should find out immediately. That needs the real-time
connection (module M8). Until then the services already call hooks such as `realtime.memberRemoved(...)`
that do nothing; M8 swaps in real ones without touching the services.

## The canvas engine (`client/src/features/canvas/engine/`)

The whiteboard is drawn by a plain JavaScript class, `CanvasEngine`, that knows nothing about React.
`Whiteboard.jsx` only creates it, keeps it the right size, and passes elements in.

- **World vs screen coordinates.** Everything stored on a board uses _world_ coordinates (an endless
  plane). The _viewport_ (`pan` + `zoom`) maps world to pixels. `viewport.js` holds that maths as pure
  functions, so it is easy to test.
- **Nothing is drawn immediately.** Changing anything only marks the canvas "dirty" and asks for one
  animation frame; the drawing happens once per frame, however many changes arrived.
- **Two canvases.** The _static_ one holds the grid and committed elements; the _overlay_ one holds
  temporary things (the stroke being drawn, selection handles). Tools use `engine.setOverlayPainter`.
- **Only what is visible is drawn.** `spatialIndex.js` files each element by position, so a redraw looks
  only at the elements near the screen, not at all of them.
- **Tools get "pointer" events** in world coordinates (`engine.on("pointer", ...)`); see `input.js` for
  the exact phases (`down`, `move`, `up`, `cancel`, `hover`).
- **Colours live in one file:** `engine/theme.js`.
- **Try it:** run the app in development and open `/_canvas` - a lab that fills the board with thousands
  of made-up elements and times redraws. It is not part of the production build.

## Drawing tools (`client/src/features/canvas/`)

- **Every change to the board is an _operation_** (`create`, `update`, `delete`), sent through
  `ElementStore.apply(ops)`. The store checks each one with the shared Zod schemas
  (`shared/src/schemas/element.js`) and tells its listeners. Nothing else edits elements, so live
  sync (M8) and undo (M11) can wrap this one function.
- **A tool is a small class** (`tools/Tool.js`): `onPointerDown / Move / Up / Cancel`, `onKeyDown`,
  and `paint` for temporary drawing on the overlay. While you drag, a tool only paints a preview;
  when you let go it makes **one** `store.apply(...)` call.
- **`ToolController`** connects the engine, the store, the tools and the UI state
  (`store/canvasUi.js`: active tool, style, selection, text editing). It also keeps the canvas in
  step with the store and ignores pointer events when the user is a viewer.
- **Pure helpers are separate from tools** so they are easy to test: `simplify.js` (shrinks a stroke),
  `shapeDraft.js` (rectangle/line geometry, Shift rules), `resize.js` (handles), `styleMapping.js`
  (which style fields apply to which element).
- **UI pieces:** `Toolbar.jsx`, `StylePanel.jsx`, `TextEditor.jsx`, and `BoardCanvas.jsx` that assembles
  them. Client tests run in Node without a browser, so tests drive the tools with fake pointer events
  (`client/test/canvas/helpers.js`) instead of rendering components.
- **Text and sticky notes share one editor box** (`TextEditor.jsx`). `tools/editing.js` picks the right
  "describe it" and "save it" rules for each. A note is only stored when its box closes, so backing out
  leaves nothing behind; note colours come from a fixed list of seven in `shared`.
- **Adding a tool:** write a `Tool` subclass, register it in `tools/toolInfo.js`, and (if it has its
  own style fields) teach `styleMapping.js` about them.

## Live collaboration (M8)

**On the server** (`server/src/sockets/`, `services/elementService.js`):

- `index.js` checks the login token when a browser connects. `boardHandlers.js` handles what a connected
  browser can do: `board:join` / `board:leave`, `ops:submit` (save changes) and the live previews.
- **Nothing a browser says is trusted.** Joining looks the board and membership up in the database; the
  role comes from `roomRegistry.js` (kept current by the REST routes); every message is checked with the
  shared schemas.
- `elementService.applyOps` checks each change, applies it to a copy in memory, tells the other people,
  then saves with one `bulkWrite`. Batches for one board run one after another, and batches that queue up while
  one is being saved are read and written **together** (group commit, `applyOps`/`applyGroup`): without it, 20 people
  drawing on one board built a save queue that never emptied.
- **Opening a board** (`board:join`): the server puts you in the room first, waits for that board's changes
  that are being saved right now, then sends the board. A board of 5 000+ elements is sent in chunks
  (`board:snapshot-chunk`) so the first part shows quickly. Changes made by others during the load are
  held back by the browser (`BoardSync.loading`) and applied afterwards, newer ones only (revision check).
- **Saving must be repeatable:** `elementService` writes creates as upserts and re-counts the board's
  elements after a retry, so sending a change twice never duplicates it. `drain()` finishes the saves in
  progress when the server shuts down. `npm run verify:board -- <id>` checks a board against the database.
- `realtime.js` is how normal REST routes (rename, delete, change a role, remove a member) reach people who
  have the board open. It is created before the socket server and attached afterwards.

**On the client** (`client/src/lib/realtime.js`, `features/canvas/sync/`):

- `RealtimeClient` is the only code that touches the socket: connect, reconnect, refresh the token, join,
  submit. Screens never use the socket directly.
- `BoardSync` keeps the `ElementStore` and the server in step. **Going out:** a change goes into the
  `OpQueue`, is sent at once (later ones every 50 ms) and removed when the server confirms it. **Coming
  in:** other people's changes go through `store.applyRemote()`; the lines they are drawing are shown by
  `GhostLayer`. **Healing:** after a reconnect or any disagreement the board is loaded again and the
  changes still waiting are shown on top and sent.
- **Who is here and where they point (M9):** the server sends the people list when you join and
  `presence:*` events afterwards; `PresenceTracker` keeps `store/presenceStore.js` up to date and makes the
  "Alex joined" toasts. Pointers travel as small volatile `cursor:update` messages (id + position only).
  `CursorState` holds where each cursor is and glides it toward its newest position; `CursorLayer.jsx` writes
  those positions straight to DOM elements once per frame, so moving cursors never re-render React.
  `PresenceBar.jsx` is the avatar list, `PresenceToasts.jsx` the toasts. Your own pointer is shared by
  `BoardSync.cursorMoved` (at most every 40 ms), for viewers too.
- **Undo / redo (M11):** `ElementStore.apply()` also works out the inverse of what it applied. `History`
  (`features/canvas/history/`) keeps one step per `apply()` call - one gesture - and undoes/redoes by applying
  the stored operations through the same `apply()` (marked `track: false` so they are not recorded again),
  which is why undo is queued, saved and shown to others like any other edit. Only local changes are
  recorded, so undo never touches other people's work. Names for the buttons come from `describe.js`.
- **Export PNG (M12):** `features/canvas/export/exportPng.js` plans the image (padding, scale, size limits),
  draws the elements with the same renderers onto a hidden canvas, and downloads the PNG. It reads
  `engine.getElements()` / `engine.exportBounds()` and never touches the overlay layers, so cursors and
  selection cannot end up in the picture. `useBoardExport` + `ExportControls.jsx` are the button; the
  shortcut is handled in `ToolController`.
- Tools never know about the network. They call `context.broadcast.*` to show others what they draw.
- To follow one change end to end: draw a stroke -> `PenTool.finish` -> `store.apply` -> `BoardSync.onStoreChange`
  -> `OpQueue` -> `ops:submit` -> `boardHandlers` -> `elementService.applyOps` -> `ops:applied` to the
  others -> their `BoardSync.onApplied` -> `store.applyRemote` -> their canvas.

## How the client is organised

```
client/src/
  lib/          plain helpers with no UI: api.js (talks to the server), boards.js, redirect.js
  store/        shared app state (who is signed in)                     - Zustand
  components/   small reusable pieces: Field, ConfirmDialog, RequireAuth
  features/     pieces that belong to one feature (features/boards/...)
  pages/        one file per screen / URL
  routes.jsx    which URL shows which page
```

- Pages call `lib/` functions (`createBoard(...)`), never `fetch` directly.
- `lib/api.js` adds the login token to requests and quietly refreshes it when it expires.
- The design system (colours, fonts, glass look) is **not** applied yet - it arrives in module M17.
  Until then pages are plain, accessible HTML.

## The app shell, accessibility and keyboard (M13)

- `components/AppLayout.jsx` wraps every page: skip link, header, `Toaster` (messages), `Announcer`
  (screen-reader-only live text) and `SessionExpiredDialog`. Show a message with
  `toast("text", { kind })` (`store/toastStore.js`); speak something with `announce("text")`.
- **Keyboard model:** the toolbar uses a roving tabindex (one Tab stop, arrows inside). The board is
  one focusable container; `ToolController` and `engine/input.js` handle keys **only when
  `event.target` is the container itself**, so buttons inside it (zoom, note colours) keep Tab and
  Enter. Esc then Tab leaves the board, so a keyboard user is never trapped.
- `Modal.jsx` gives focus back to the button that opened it.
- **Outline panel** (`features/canvas/outline/`): `describeElement` turns an element into a spoken
  sentence; `RemoteAnnouncer` (`a11y/`) announces other people's changes, rate-limited.
- **Shortcuts** live in one list (`help/shortcuts.js`) that feeds the dialog.
- **Session handling:** only a 401 from refresh means "signed out"; a down server gives the
  `unavailable` status. A mid-use expiry sets `expired` and the dialog appears over the page.
- Tests: `client/test/a11y/` runs axe-core and the keyboard-trap checks. Add one when you add a page.

## The landing page (`client/src/landing/`)

The public page at `/`. It is self-contained so the rest of the app is not affected: it has its own stylesheet
(`landing.css`, every rule starts with `.lp`) and loads only when `/` is visited (`routes.jsx` lazy-loads it).

| File                                                  | What it does                                                                                               |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `content.js`                                          | All the words and the slide colours. Change copy here.                                                     |
| `Landing.jsx`                                         | Puts the page together; decides whether to show the opening screen; starts smooth scrolling.               |
| `motion.js`                                           | Registers GSAP and its plugins once; `usePrefersReducedMotion`; Lenis smooth scrolling; scroll-to-section. |
| `Loader.jsx`, `Hero.jsx`, `ThrowCard.jsx`, `Menu.jsx` | Opening screen, first screen, the card you can throw, the right-hand menu strip.                           |
| `Showcase.jsx`, `Art.jsx`                             | The pinned feature slides (circle wipes) and the four little animations in the blob.                       |
| `Cards.jsx`, `How.jsx`, `Ending.jsx`                  | Feature cards, the moving band and steps, the closing section and footer.                                  |

How the animation is organised: each component builds its animations inside `gsap.context(...)` in a
layout effect and calls `ctx.revert()` when it goes away (so React's double effects and navigation leave nothing
behind). **Pinned scrolling uses one scrubbed timeline** (`Showcase.jsx`). Text that slides up lives in a clipped
`.lp-line` box. Two animations never write the same property of the same element (the entrance uses `scale` /
`yPercent`, scrolling uses `y` / `x`), because the later one would overwrite the earlier one's start values.
With `prefers-reduced-motion` nothing is created: the sections are just stacked (`.lp-showcase--static`).
Callbacks from a timeline that React has already torn down must be ignored (see the `alive` flag in `Loader.jsx`).

Tests: `client/test/landing/content.test.js` (words, icons, colour contrast) and `e2e/tests/landing.spec.js`
(real browser, axe, reduced motion, phone width).

## Tests

| Command                  | What it runs                                                                 |
| ------------------------ | ---------------------------------------------------------------------------- |
| `npm test`               | Everything below                                                             |
| `*.test.js`              | Fast tests with no database (fakes stand in for the database)                |
| `*.int.test.js` (server) | Real database tests against the Atlas **test** database (`MONGODB_TEST_URI`) |
| `npm run check`          | Lint + formatting + all tests - run this before calling a module done        |
| `npm run test:e2e`       | Real Chrome, 2-3 windows, AC-01 to AC-15 (`e2e/`, own server and client)     |
| `npm run test:all`       | `check` + `test:e2e`                                                         |
| `npm run test:coverage`  | Coverage with a 70 % gate (server services/middleware, client non-UI code)   |

The end-to-end tests live in `e2e/`: `helpers.js` makes people and boards through the API and then
drives the browser; `server-control.js` can kill and restart the end-to-end server; `cleanup.js` removes
the `e2e-...@example.test` users it created. Add a test there when you add a flow people use.
`docs/DEFINITION_OF_DONE.md` is the checklist for calling a change done.

The database tests wipe the test database before each test and refuse to run unless its name contains
`test`.

## Adding a feature (the usual order)

1. Shared rule or schema in `shared/` if both sides need it.
2. Model in `server/src/models/` (and add it to `initModels` in `models/index.js`).
3. Service → controller → route → register the route in `app.js`.
4. Tests: a fast route test with fakes, plus a database test for the real behaviour.
5. Client: a function in `client/src/lib/`, then the page/component that uses it.
