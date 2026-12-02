# Boardly — Product Requirements Document (PRD)

| | |
|---|---|
| **Product** | Boardly — real-time collaborative whiteboard |
| **Source document** | COL-WEB-2026-132-SRS-v1.2 (Internal – Restricted) |
| **PRD version** | 1.1 — adds §0 project constraints, the Space design system (§13.0) and module M17 |
| **Date** | 2026-10-02 |
| **Stack (mandated)** | MongoDB · Express · React · Node.js · Socket.IO · HTML5 Canvas API · JWT |
| **UI design source** | `docs/DESIGN.md` — *Space – Visual Ideation Workspace*, followed strictly (see §13.0 and module M17) |
| **Hosting / data** | MongoDB **Atlas** and other online services only — no Docker, no local MongoDB, no GitHub/CI for now (see §0) |
| **Status** | Draft for team review — Section 5.5 lists decisions that need sign-off |
| **Classification** | Internal – Restricted (inherited from the SRS) |

> **How to use this document.** Section 5 records everything found while scrutinising the SRS (gaps, ambiguities, derived requirements, decisions). Sections 7–8 fix the architecture and data models. **Section 9 is the build manual: one self-contained spec per module (M0–M17)**, each with scope, rules, tasks, edge cases and acceptance criteria, so a module can be picked up and implemented independently. Sections 10–12 are the API / real-time / sync contracts. Section 19 traces every SRS requirement to a module and a test.

---

## 0. Project constraints

These constraints were set by the project owner after PRD v1.0 and **take precedence over anything else in this document**. Where a later section still mentions Docker, GitHub, CI, pull requests, or the dashboard at `/`, read it through this table.

| # | Constraint | Effect |
|---|---|---|
| C-1 | **No Docker** | No `docker-compose`, no containers. The only local prerequisites are Node.js and npm. |
| C-2 | **No GitHub / CI for now** | No remote repository, GitHub Actions, PR workflow, branch protection, Husky or gitleaks hooks (hooks need a git repo). Checks run locally through npm scripts (`npm run lint`, `npm test`, `npm run test:e2e`). `.gitignore` and "secrets only in untracked `.env` files" still apply from day one. ⚠ The SRS mid-point review requires a repository link with full commit history — see risk **R13**; git/hosting must be introduced before ≈ 50 % of the delivery period. |
| C-3 | **MongoDB = Atlas only; no DB setup work now** | No local MongoDB, no provisioning scripts, no DB setup in the early modules. The server reads `MONGODB_URI` (Atlas SRV string) from `.env`. Cluster, DB user and Network Access (IP allow-list) are created by the team in the Atlas console when the first DB-backed module starts (M1). Mongoose creates collections/indexes on first connect. |
| C-4 | **UI strictly follows `docs/DESIGN.md`** | Every screen and component uses the tokens, glass surfaces, grid, typography, icons and motion rules in §13.0. The **landing page (M17)** is the visual reference: all other pages reuse its layout patterns (§13.0.11). No off-system colours, fonts, radii, shadows or icon sets. |
| C-5 | **Landing page is `/`** | The public landing page lives at `/`. The board list (Dashboard, M4) moves to **`/boards`**; post-login redirect goes to `/boards`. |
| C-6 | **Module-by-module, on command** | Nothing is implemented until the owner says so. Each module is then built, reviewed and accepted before the next starts. **Build order (updated by the owner): M0 → M1 → M2 → M3 → M4 → M5 …, backend and logic first. M17 (design system & landing page) and visual polish are deferred**, because the design may still change; UI in earlier modules is functional and minimally styled until M17 runs. |
| C-7 | **Existing scaffold** | `C:\Boardly` already contains a `client/` npm workspace with React 19, React Router 7, Vite, `@fontsource/chewy`, `@fontsource/patrick-hand`, `@solar-icons/react` and `gsap` (empty `components/ lib/ pages/ sections/ styles/` folders). It has no `server/`, no `shared/`, and no git repository. M0 builds on this scaffold rather than recreating it. |

---

## Table of contents

0. [Project constraints (read first)](#0-project-constraints)
1. [Overview](#1-overview)
2. [Goals, non-goals, success metrics](#2-goals-non-goals-success-metrics)
3. [Users, roles and key journeys](#3-users-roles-and-key-journeys)
4. [SRS requirements baseline](#4-srs-requirements-baseline)
5. [SRS scrutiny: findings, derived requirements, decisions](#5-srs-scrutiny-findings-derived-requirements-decisions)
6. [Scope and release plan](#6-scope-and-release-plan)
7. [System architecture](#7-system-architecture)
8. [Data models](#8-data-models)
9. [Module specifications (M0–M17)](#9-module-specifications)
10. [REST API reference](#10-rest-api-reference)
11. [Real-time (Socket.IO) protocol](#11-real-time-socketio-protocol)
12. [Sync, conflict resolution, throttling design](#12-sync-conflict-resolution-throttling-design)
13. [UI/UX specification](#13-uiux-specification)
14. [Non-functional targets and verification](#14-non-functional-targets-and-verification)
15. [Security specification](#15-security-specification)
16. [Testing and acceptance](#16-testing-and-acceptance)
17. [Delivery plan, mid-point plan, team workflow](#17-delivery-plan-mid-point-plan-team-workflow)
18. [Risks and mitigations](#18-risks-and-mitigations)
19. [Traceability matrix](#19-traceability-matrix)
20. [Appendices](#20-appendices)

---

## 1. Overview

Boardly is a web-based collaborative whiteboard. Multiple users sketch, add sticky notes and organise ideas on a shared canvas; every stroke, note and movement made by one participant appears for everyone else in the room in real time. Boards live in **invite-based rooms** (study groups, project planning, classroom brainstorming), and board content is **persisted** so a session can be closed and resumed without data loss.

**The one-sentence product promise:** *open a link, draw together, come back tomorrow and everything is still there.*

### 1.1 Terminology (fixed vocabulary — use these words in code, UI and docs)

| Term | Meaning |
|---|---|
| **Board** | The persistent whiteboard: metadata + its elements. Stored in MongoDB. |
| **Room** | The live Socket.IO channel for one board (`board:<boardId>`). One board ↔ one room. The SRS uses "room" and "board" loosely; we separate *persistent thing* (board) from *live session* (room). |
| **Element** | Any object on the canvas: `stroke`, `shape`, `text`, `note`. |
| **Member** | A registered user with a role on a board. |
| **Role** | `owner`, `editor`, `viewer` (view-only). |
| **Invite** | A server-side record that grants a role to whoever redeems it. Delivered as an **invite link** (`/join/<code>`) or as a typed **room code** (`<code>`); both are the same code. |
| **Op** | One atomic change to an element (`create` / `update` / `delete`). |
| **Preview** | A transient, non-persisted broadcast of an in-flight gesture (live stroke, note being dragged). |
| **Presence** | Who is connected, their colour, and their cursor position. |

---

## 2. Goals, non-goals, success metrics

### 2.1 Goals (from SRS §2, made testable)

| # | Goal | Verified by |
|---|---|---|
| G1 | MERN collaborative whiteboard, multiple simultaneous users on one board | AC-02, load test (20 users) |
| G2 | Real-time sync of drawing, notes, presence via WebSockets | AC-02, AC-03, AC-04 |
| G3 | Room creation, invite-based access, edit/view-only permissions | AC-01, AC-06 |
| G4 | Board state persisted; close and resume without loss | AC-05, AC-13 |
| G5 | Clean, responsive canvas UI for desktop and tablet | NFR-05/06 checks, manual UAT |

### 2.2 Non-goals (explicitly out of scope for this release)

Voice/video/chat · comments or @mentions · version history / time-travel · image/file upload onto the canvas · OAuth/social login · email verification and password reset (needs mail service — see Q-03) · true CRDT/OT text merging · pixel-level (partial-stroke) eraser · board templates · ownership transfer · native mobile apps · offline-first editing (only short-outage reconnect buffering is in scope) · billing/teams/organisations · AI features · i18n (English UI only; Unicode content is supported).

### 2.3 Success metrics

| Metric | Target |
|---|---|
| All **Must** requirements (FR-01, 02, 04, 05, 06, 08) pass UAT | 100% |
| All **Should** requirements (FR-03, 07, 09, 10) pass | 100% (they appear in UAT criteria or are cheap; justify any gap) |
| AC-01…AC-06 demonstrated live with two browsers | 6/6 |
| Stroke end-to-end latency (client→server→client), p95 | ≤ 150 ms (same region) |
| Cursor update latency, p95 | ≤ 100 ms |
| Board with 5,000 elements opens, p95 | ≤ 3 s |
| Drawing frame rate with 5,000 elements | ≥ 55 fps desktop, ≥ 30 fps tablet |
| Data loss on abrupt client disconnect | 0 acknowledged ops lost |
| Mid-point demo covers FR-01, 02, 04, 05 | Yes, via 3–5 min screen recording |

---

## 3. Users, roles and key journeys

### 3.1 Personas

| Persona | Context | Needs |
|---|---|---|
| **Maya — study-group organiser** | Creates a board, shares a link with 5 classmates | One-click create, easy sharing, view-only option for guests |
| **Sam — participant** | Joins via link on a laptop or tablet | Joins in seconds, sees others' cursors, simple tools, can undo own mistakes |
| **Prof. Rao — classroom facilitator** | Runs a brainstorm with 20 students | Control who can edit; students mostly viewers, selected editors; export result |
| **Dana — returning user** | Reopens yesterday's board | Dashboard lists boards, content restored exactly |

### 3.2 Permission matrix (authoritative; enforced on **server**, mirrored in UI)

| Capability | Owner | Editor | Viewer |
|---|:-:|:-:|:-:|
| View board, see live changes, see presence/cursors | ✔ | ✔ | ✔ |
| Pan / zoom (local view only) | ✔ | ✔ | ✔ |
| Export PNG | ✔ | ✔ | ✔ |
| Create / move / edit / delete elements, notes | ✔ | ✔ | ✘ |
| Undo / redo own actions | ✔ | ✔ | ✘ |
| Share: create/revoke invites | ✔ | ✘ | ✘ |
| Change member role / remove member | ✔ | ✘ | ✘ |
| Rename board | ✔ | ✘ | ✘ |
| Delete board / clear board | ✔ | ✘ | ✘ |
| Leave board | ✘ (must delete) | ✔ | ✔ |

### 3.3 Key journeys

1. **Create & share:** Register → Dashboard → *New board* → board opens (user is owner) → *Share* → choose role + expiry → copy link → send.
2. **Join:** Open `/join/<code>` (or enter code on Dashboard) → login/register if needed → admitted at the invite's role → board opens with current content and live presence.
3. **Collaborate:** Draw / add notes → others see it live; cursors with names visible; undo own actions.
4. **Resume:** Close tab → reopen board from Dashboard → content restored.
5. **Export:** *Export PNG* → file downloads.

---

## 4. SRS requirements baseline

(Verbatim intent of the SRS, normalised. Priority = MoSCoW from the SRS.)

### 4.1 Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-01 | A registered user can create a board and is assigned ownership. | Must |
| FR-02 | Users can join an existing board using an invite link or room code. | Must |
| FR-03 | Edit and view-only permission levels for each participant of a board. | Should |
| FR-04 | Freehand drawing, basic shapes, text, colour selection and eraser tools on a shared canvas. | Must |
| FR-05 | Canvas changes by any participant synchronise to all other connected participants. | Must |
| FR-06 | Users can add, move, edit and colour-code sticky notes anywhere on the canvas. | Must |
| FR-07 | Show the cursor position and display name of each connected participant. | Should |
| FR-08 | Persist board state and restore it when the board is reopened. | Must |
| FR-09 | Undo and redo of a user's own actions. | Should |
| FR-10 | Each user sees a list of boards they own or have joined. | Should |
| FR-11 | A board can be exported as a PNG image. | Could |

### 4.2 Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-01 | Performance | Changes by one participant appear to others without noticeable delay in normal collaborative use. |
| NFR-02 | Scalability | Stays responsive as records and concurrent users grow. |
| NFR-03 | Security | All API endpoints enforce authentication and role-based authorisation. Credentials, tokens, connection strings never committed. |
| NFR-04 | Reliability | Board content persisted so work is not lost if a participant disconnects unexpectedly. |
| NFR-05 | Usability | Operable without training; visible feedback for every user action. |
| NFR-06 | Compatibility | Current major desktop browsers; usable at tablet sizes. |
| NFR-07 | Accessibility | Interactive controls keyboard-reachable and clearly labelled. |
| NFR-08 | Maintainability | Consistent style, modular components, documented environment setup in repo. |

### 4.3 Acceptance criteria (UAT)

| ID | Ref | Criterion |
|---|---|---|
| AC-01 | FR-02 | Given a user holds a valid invite link or room code, when they open it, then they are admitted at the permission level assigned to them. |
| AC-02 | FR-05 | Given two users have the same board open, when one draws a stroke, then it appears on the other's canvas without a page refresh. |
| AC-03 | FR-06 | Given a user adds a sticky note and moves it, when the action completes, then the note appears at its new position for all other participants. |
| AC-04 | FR-07 | Given multiple participants are connected, when one moves their pointer across the canvas, then others see that participant's cursor and display name. |
| AC-05 | FR-08 | Given a board has saved content, when a user closes the browser and reopens the board, then previous content is restored. |
| AC-06 | FR-03 | Given a participant holds view-only permission, when they attempt to draw or edit, then the action is prevented and board content is unchanged. |

### 4.4 Mid-point review (≈60% of delivery period)

Deliver: **repository link** (full commit history), **demo video** (3–5 min screen recording of the running app; slides/mockups not accepted), **status note**. Assessed on Must requirements; **FR-01, FR-02, FR-04, FR-05 must be demonstrable.** Commit history is reviewed for *distributed contribution* and *sustained work*. Outcomes go to the team leader.

### 4.5 Deliverables (SRS §8)

Working prototype (multi-user drawing, notes, live presence) · backend REST + Socket.IO APIs (auth, rooms, board state, collaboration events) · responsive React frontend · documentation of **architecture, data models, real-time event structure** · short demo with ≥ 2 users collaborating live.

---

## 5. SRS scrutiny: findings, derived requirements, decisions

This section records the result of reading the SRS line-by-line. Anything the SRS leaves open is turned into an explicit **decision (D-xx)** with a default; items that need a stakeholder answer are in **5.6 (Q-xx)** and proceed on the default unless told otherwise.

### 5.1 Document-quality findings

| # | Finding | Resolution |
|---|---|---|
| F-01 | §6 acceptance table is garbled: "AC-03 AC-04 FR-06 FR-07 …" merges two rows. | Interpreted as **AC-03 → FR-06**, **AC-04 → FR-07** (matches the order of the criteria text). Confirm with SRS owner. |
| F-02 | **FR-03 (Should)** and **FR-07 (Should)** each have a UAT criterion (AC-06, AC-04) while §6 says criteria "shall be demonstrated". | Treat FR-03 and FR-07 as **effectively mandatory** for acceptance. |
| F-03 | FR-01/02 mid-point items imply roles are needed early: AC-01 says admitted "at the permission level assigned". | Role model and invite roles are built in M3 from day one; *enforcement* completes in M8 but the data and UI badge exist at mid-point. |
| F-04 | **FR-09 (Undo), FR-10 (Board list), FR-11 (PNG)** have no acceptance criteria. | Team-defined criteria AC-09, AC-10, AC-11 added (§16.3). |
| F-05 | NFR-01, NFR-02, NFR-06 use unquantified wording ("noticeable", "grows", "major"). | Quantified in §14 (D-14, D-15, D-16). |
| F-06 | SRS says "registered user" and JWT auth but has **no requirement for sign-up/login/logout/profile**. | Derived requirements DR-01…DR-03 (§5.2). |
| F-07 | SRS says nothing about invite management (revoke/expiry), member management, board rename/delete, pan/zoom, connection status handling. | Derived requirements DR-04…DR-10. |
| F-08 | "Room", "board", "room code", "invite link" used interchangeably. | Vocabulary fixed in §1.1; room code = invite code (D-02). |
| F-09 | FR-07 "display name" — no profile/display-name field exists in the SRS. | Users have a `displayName` set at registration, editable (DR-02). |
| F-10 | NFR-07 requires keyboard reach; a canvas is pointer-centric. | Defined keyboard alternatives and an accessible outline panel (M13, D-12). |
| F-11 | NFR-04 "work is not lost if a participant disconnects" — ambiguous between *their* work and *others'* work. | Interpreted for both: acknowledged ops are durable on the server independent of any client; only an **uncommitted in-progress gesture** can be lost (D-08). |
| F-12 | Deliverable "Documentation of … real-time event structure" implies a formal event catalogue. | §11 is the event catalogue; copy into `docs/REALTIME_EVENTS.md` (M16). |
| F-13 | Approach guideline order (auth/rooms → single-user drawing → Socket.IO) shapes the plan; mid-point at 60% needs FR-05 (sync) already working. | Phase plan in §6.3 / §17 puts sync + minimal persistence **before** the 60% line. |
| F-14 | Delivery duration, team size and tech beyond MERN+Socket.IO are not stated. | Plan expressed in % of delivery period + an illustrative 10-week mapping; extra libraries are *recommendations* (§7.2). |

### 5.2 Derived requirements (not in SRS, required for a working product)

| ID | Derived requirement | Module | Priority |
|---|---|---|---|
| DR-01 | Users can register, log in, log out; session survives refresh (refresh-token flow). | M1 | Must |
| DR-02 | Users have a display name (2–40 chars) shown in presence and member lists; editable. | M1 | Must |
| DR-03 | `GET /me` and profile update; password change (optional). | M1 | Should |
| DR-04 | Owner can create, list, revoke invites with role, optional expiry and max-uses. | M3 | Must |
| DR-05 | Owner can list members, change a member's role live, remove a member (kicks live session). | M3 | Should (needed for FR-03 to be useful) |
| DR-06 | Owner can rename and delete a board; members can leave. | M2 | Must |
| DR-07 | Pan and zoom the canvas (local to each viewer); content located in world coordinates. | M5 | Must (usability) |
| DR-08 | Select tool: select, move, resize, delete, restyle existing elements. | M6 | Must (FR-06 needs "move") |
| DR-09 | Connection-state UX: connecting / connected / reconnecting / offline; autosave status indicator. | M8, M13 | Must (NFR-05) |
| DR-10 | Input validation, payload limits, and rate limiting on REST and sockets. | M14 | Must (NFR-03) |
| DR-11 | Health endpoint, structured logging, graceful shutdown that flushes pending writes. | M0, M10 | Should |
| DR-12 | Setup documentation and `.env.example` (NFR-08). | M0, M16 | Must |

### 5.3 Module inventory (what "each module" means)

| ID | Module | SRS coverage |
|---|---|---|
| M0 | Project foundation & tooling | NFR-08, NFR-03 (secrets) |
| M1 | Authentication & user profile | DR-01–03, NFR-03 |
| M2 | Board (room) management | FR-01, DR-06 |
| M3 | Invites, membership & permissions | FR-02, FR-03, DR-04–05 |
| M4 | Dashboard (board list) | FR-10 |
| M5 | Canvas engine (viewport & rendering) | FR-04 (foundation), DR-07, NFR-01 |
| M6 | Drawing tools & styling | FR-04, DR-08 |
| M7 | Sticky notes | FR-06 |
| M8 | Real-time collaboration core | FR-05, NFR-01, NFR-02 |
| M9 | Presence & live cursors | FR-07 |
| M10 | Persistence & recovery | FR-08, NFR-04 |
| M11 | Undo / redo | FR-09 |
| M12 | Export PNG | FR-11 |
| M13 | UI/UX shell, responsive & accessibility | NFR-05, 06, 07 |
| M14 | Security hardening & NFR verification | NFR-01, 02, 03 |
| M15 | Testing & QA | all ACs |
| M16 | Documentation & demo | §8 deliverables, NFR-08 |
| M17 | Design system & landing page (Space) | C-4, C-5; visual layer of NFR-05/06/07 |

### 5.4 Edge cases and hidden complexity the SRS does not mention

* Two users edit the same note/shape simultaneously (conflict policy needed → §12.3).
* User deleted while connected / role changed mid-session / invite revoked after use.
* Same user opens the board in two tabs (presence de-dup, undo scoping).
* Tablet input: touch + pen (Pointer Events, palm rejection, no page scroll while drawing).
* High-DPI screens (`devicePixelRatio`) and canvas resize.
* Large strokes (thousands of points) → decimation and caps.
* Reconnect with pending local edits → idempotent ops and snapshot resync.
* Viewer attempts to bypass UI (crafted socket events) → server must reject.
* Brute-forcing invite codes → entropy + rate limit.
* Board deleted while others are in it → eject gracefully.
* Server restart while users are connected → clients reconnect and resync; no data loss for acked ops.

### 5.5 Decisions (defaults — change only via a PRD revision)

| ID | Decision |
|---|---|
| D-01 | **Login required to join** a board (no anonymous guests). JWT + room-level membership is then uniform for REST and sockets. |
| D-02 | Invite and room code are the **same** unguessable code; link = `https://<host>/join/<code>`. |
| D-03 | Role is attached to the **invite**; redeeming creates a **membership**. If the user is already a member, the higher role is kept (no silent downgrade). |
| D-04 | Three roles: `owner` (exactly one, the creator), `editor`, `viewer`. |
| D-05 | Canvas is an **infinite 2D world** in world coordinates (soft clamp ±50 000 units), with per-user pan/zoom (10 %–400 %). |
| D-06 | **Everything is a vector element** stored individually (one MongoDB document per element). The canvas is re-rendered from the element list. No raster storage. |
| D-07 | **Sticky notes and text are rendered on the canvas** (same pipeline, same z-order, trivially exportable); editing uses a temporary DOM `<textarea>` overlay positioned over the element. |
| D-08 | An uncommitted in-progress gesture (half-drawn stroke) is lost if the author disconnects. All committed ops are durable once acknowledged. |
| D-09 | **Eraser = object eraser**: removes whole elements it touches (one gesture = one undo step). No partial-stroke erasing. |
| D-10 | **Hard delete** of elements (no tombstones). Undo of a delete re-creates the element from a full client-side snapshot with the same `id`. |
| D-11 | **Conflict policy:** server arrival order wins; field-level last-writer-wins per element; note/text content is whole-string LWW. Optional advisory "being edited by X" indicator reduces collisions (§12.3). |
| D-12 | Keyboard & a11y: all toolbar/UI controls keyboard-operable; an **Outline panel** lists elements for keyboard/screen-reader users; shortcuts for creating notes/text; arrow keys nudge selection. Free-hand drawing itself remains pointer-based (documented limitation). |
| D-13 | Undo/redo is **per user, per session**: cleared on reload/leave; max 100 steps; never undoes other users' actions. |
| D-14 | NFR-01 target: p95 ≤ 150 ms stroke relay, ≤ 100 ms cursors, at ≤ 20 users/board, same region. |
| D-15 | NFR-02 targets: 20 concurrent users/board (hard cap 50), 100 concurrent active boards on a single Node instance, 5 000 typical / 20 000 max elements per board. Horizontal scale path = Redis adapter + sticky sessions (documented, not built). |
| D-16 | NFR-06: latest two stable versions of Chrome, Edge, Firefox, Safari (desktop); tablet = iPadOS Safari & Android Chrome at ≥ 768 px wide. |
| D-17 | Autosave only (no Save button); visible status: *Saving… / All changes saved / Offline – will sync*. |
| D-18 | PNG export captures **all content bounds + 32 px padding**, white background by default, optional transparent. Done client-side. |
| D-19 | Board deletion = **hard delete with cascade** (memberships, invites, elements) after typed-name confirmation. |
| D-20 | Monorepo with npm workspaces: `client/`, `server/`, `shared/` (constants, Zod schemas, event names). |
| D-21 | Auth: short-lived **access JWT (15 min)** in memory + **refresh token (7 d)** in an httpOnly, SameSite=Strict cookie, rotated on use. |
| D-22 | **Atlas only** (C-3). `MONGODB_URI` in `.env`; Mongoose `autoIndex` creates indexes; a separate Atlas database `boardly_test` is used for automated tests, never the dev DB. |
| D-23 | **No Docker / GitHub / CI** (C-1, C-2). Verification is by local npm scripts plus the manual checklist (§16). |
| D-24 | **Dark theme only.** DESIGN.md prose says "light mode" but every token is dark; tokens win: background `#000000`, surface `#18181B`, text `#F1F5F9`, border `#27272A`. |
| D-25 | **Radii:** buttons and cards use `0px` (explicit component tokens). The radius family 4 / 5 / 10 / 12 / 9999 px is used for the rest: inputs 4, tooltips 5, menus/popovers/toasts 10, dialogs and floating panels 12, badges/avatars/status dots 9999. |
| D-26 | **Colour policy:** UI chrome uses only the core palette (primary, secondary, tertiary, neutral, black/surface/border) plus **one semantic `danger` `#FF6B6B`** for errors and destructive actions. Whiteboard *content* palettes (ink, sticky notes, presence colours) are content, not chrome, and may extend the palette (§13.5). |
| D-27 | **Fonts & icons:** Chewy (display) and Patrick Hand (labels) self-hosted via `@fontsource`; system font for body; icons are **Solar, Linear** via `@solar-icons/react`. **Motion is minimal**, `ease`; GSAP ScrollTrigger is used on the landing page only. |
| D-28 | **Routes:** `/` landing, `/login`, `/register`, `/boards` dashboard, `/join/:code`, `/board/:boardId`. |
| D-29 | **Canvas theme:** black workspace with a dot grid, default ink `#F1F5F9`; PNG export default background = dark (matches workspace), transparent optional, white = Could. |

### 5.6 Open questions (proceed on default unless answered)

| ID | Question | Default |
|---|---|---|
| Q-01 | Total delivery duration, sprint dates, team size? (needed to fix dates for the 60 % mid-point) | Plan in %, 10-week illustration |
| Q-02 | Is anonymous/guest viewing wanted? | No (D-01) |
| Q-03 | Are email verification / password reset required? | Out of scope |
| Q-04 | Expected max concurrent users per board? | 20 (cap 50) |
| Q-05 | Must the demo run on a hosted URL, or is local OK? | Local + optional hosted (Render/Railway + Atlas + Vercel/Netlify) |
| Q-06 | Export: full board vs current viewport? | Full board (D-18) |
| Q-07 | Can owners change roles after joining? | Yes (DR-05) |
| Q-08 | Soft delete / recovery for deleted boards? | No (D-19) |
| Q-09 | Persist undo history across reloads? | No (D-13) |
| Q-10 | Ownership transfer? | Out of scope |
| Q-11 | Confirm F-01 reading of the AC table. | AC-03→FR-06, AC-04→FR-07 |
| Q-12 | Is pan/zoom (infinite canvas) expected, or a fixed-size board? | Infinite with pan/zoom (D-05) |
| Q-13 | Is there a reference landing page (screenshot/URL)? DESIGN.md defines tokens and one *feature section* only; nav, hero, steps, CTA and footer are composed from those tokens in M17. | Compose from DESIGN.md (M17) |
| Q-14 | DESIGN.md says radius `0px` for buttons/cards but lists a 4–12 px radius family. Confirm D-25. | D-25 |
| Q-15 | DESIGN.md prose says "light mode" but all colour tokens are dark. Confirm dark. | Dark (D-24) |
| Q-16 | DESIGN.md gives buttons `padding: 0px` (looks like an extraction artefact). We use spacing tokens (12 / 18 px, min height 44 px). Confirm. | Spacing tokens |
| Q-17 | "Bounded" content width has no number. | 1200 px max |
| Q-18 | Brand name in UI copy — the design file is called "Space", the product is Boardly. | Boardly |
| Q-19 | When will git + a hosted repo be introduced (SRS needs a repo link at mid-point)? | By ≈ 50 % (R13) |

---

## 6. Scope and release plan

### 6.1 Prioritised scope (final)

| Tier | Contents |
|---|---|
| **MUST (acceptance-critical)** | FR-01, 02, 04, 05, 06, 08 · FR-03 and FR-07 (per F-02) · DR-01, 02, 04, 06, 07, 08, 09, 10, 12 · NFR-03, 04, 05 |
| **SHOULD** | FR-09, FR-10 · DR-03, 05, 11 · NFR-01/02/06/07/08 verified with evidence |
| **COULD (if time remains, in this order)** | FR-11 PNG export → multi-select/marquee → advisory edit-indicators → bring-to-front/back → dashboard thumbnails → "clear board" → tombstone-free resync optimisation → IndexedDB pending-queue |

> **Approach guideline honoured:** *smooth drawing performance and stable saving take priority over extra tools.* If schedule slips, drop COULD items, then reduce shapes (keep rectangle, ellipse, line, arrow), never reduce persistence or sync quality.

### 6.2 Module dependency graph

```mermaid
flowchart LR
  M0[M0 Foundation] --> M17[M17 Design system & landing]
  M17 --> M1[M1 Auth]
  M17 --> M13
  M1 --> M2[M2 Boards]
  M2 --> M3[M3 Invites & Roles]
  M2 --> M4[M4 Dashboard]
  M3 --> M4
  M0 --> M5[M5 Canvas engine]
  M5 --> M6[M6 Tools]
  M6 --> M7[M7 Sticky notes]
  M3 --> M8[M8 Realtime core]
  M7 --> M8
  M8 --> M10[M10 Persistence]
  M8 --> M9[M9 Presence & cursors]
  M10 --> M11[M11 Undo/redo]
  M8 --> M11
  M6 --> M12[M12 Export PNG]
  M5 --> M12
  M1 --> M13[M13 UI/a11y]
  M8 --> M14[M14 Security & NFR]
  M10 --> M14
  M14 --> M15[M15 QA]
  M15 --> M16[M16 Docs & demo]
```

Streams M1–M4 (backend/identity) and M5–M7 (canvas) have **no dependency on each other** and can run in parallel by different team members until they meet in M8.

### 6.3 Phases (percentages are of the total delivery period)

| Phase | % | Modules | Exit criteria |
|---|---|---|---|
| P0 Foundation & design system | 0–8 | M0, M17 | `server/` + `shared/` added, apps boot, `.env.example`, design tokens + base components + landing page live (no Docker/CI; DB connection is wired but Atlas setup waits for M1) |
| P1 Identity & rooms | 8–25 | M1, M2, M3, M4 | Register/login; create board (owner); invite & join with role; dashboard lists boards |
| P2 Single-user canvas | 25–45 | M5, M6, M7 | Smooth local drawing, all tools, select/move, sticky notes, pan/zoom |
| P3 Real-time + saving | 45–60 | M8, M10 (core) | Two browsers see each other's strokes/notes live; content survives reload |
| **▶ MID-POINT REVIEW ≈ 60 %** | | | **Demo FR-01, FR-02, FR-04, FR-05** (+ FR-06/08 if ready) |
| P4 Collaboration depth | 60–80 | M9, M11, M12, M3/M8 enforcement hardening, reconnection | FR-03 enforced server-side, cursors, undo/redo, PNG, reconnect resync |
| P5 Hardening & delivery | 80–100 | M13, M14, M15, M16 | All ACs pass, load test done, docs complete, final demo recorded |

---

## 7. System architecture

### 7.1 High-level architecture

```mermaid
flowchart TB
  subgraph Browser["Browser (React SPA)"]
    UI[React UI: pages, panels, toolbar]
    ST[Client state store]
    CE[Canvas engine<br/>static layer + overlay layer]
    SC[Socket client<br/>op queue / throttler]
  end
  subgraph Node["Node.js process"]
    EX[Express REST API<br/>auth / boards / invites]
    IO[Socket.IO server<br/>auth middleware, room handlers]
    SV[Services: auth, board, invite, element]
    MW[Middleware: JWT, RBAC, validation, rate-limit]
  end
  DB[(MongoDB<br/>users, boards, memberships,<br/>invites, elements)]
  UI --> ST --> CE
  ST <--> SC
  UI -- HTTPS REST --> EX
  SC -- WebSocket --> IO
  EX --> MW --> SV --> DB
  IO --> MW
  IO --> SV
```

**Principles**

1. **Server is the authority** for identity, roles and persistence; the client is optimistic for responsiveness.
2. **REST** for identity, boards, invites, membership (request/response, cacheable). **Socket.IO** for everything live: ops, previews, presence.
3. **Canvas is a pure function of the element list** (`render(elements, viewport)`); network code never touches the canvas context directly.
4. **One generic op pipeline** carries all element types; adding a tool does not change the protocol.
5. **Transient ≠ persistent**: previews and cursors are `volatile` (droppable, never stored); commits are acked and persisted.

### 7.2 Technology choices

| Layer | Mandated by SRS | Recommended (ratify in M0) |
|---|---|---|
| Frontend | React, HTML5 Canvas API | **Already in `client/`:** React 19, React Router 7, Vite, `@fontsource/chewy`, `@fontsource/patrick-hand`, `@solar-icons/react`, `gsap`. **To add:** Zustand (store), `socket.io-client`, Zod. Styling = CSS custom properties + CSS Modules driven by DESIGN.md tokens (no UI kit; Tailwind only if configured strictly from the tokens) |
| Backend | Node.js, Express, Socket.IO | Express 4/5, Mongoose, `jsonwebtoken`, `bcryptjs`/`argon2`, `helmet`, `cors`, `express-rate-limit`, `pino`, `zod`, `nanoid`, `cookie-parser` |
| DB | MongoDB | **MongoDB Atlas** (cloud) through Mongoose — no local MongoDB, no Docker (C-1, C-3) |
| Auth | JWT, room-level access control | Access + refresh token (D-21) |
| Quality | consistent style (NFR-08) | ESLint + Prettier, Vitest/Jest, Supertest, Playwright — all run locally via npm scripts. Husky / gitleaks / CI deferred until a git repo and hosting exist (C-2) |
| Dev env | documented setup | npm workspaces (today `client` only; M0 adds `server` and `shared`), `.env` files pointing at Atlas, `.env.example` |

### 7.3 Repository layout

```
boardly/
├─ package.json                 # npm workspaces: client (exists), server + shared (added in M0)
├─ .env.example                 # root documentation of all variables
├─ .gitignore                   # .env*, node_modules, dist, coverage
├─ README.md                    # setup, scripts, architecture overview link
├─ docs/
│  ├─ ARCHITECTURE.md  DATA_MODELS.md  REALTIME_EVENTS.md  API.md
│  ├─ SETUP.md  TESTING.md  DEMO_SCRIPT.md  CONTRIBUTING.md (deferred)  PRD.md  DESIGN.md
├─ shared/                      # imported by both apps
│  └─ src/ constants.js  events.js  schemas/ (zod)  roles.js
├─ server/
│  ├─ .env.example
│  └─ src/
│     ├─ index.js  app.js  config/ (env.js, db.js)
│     ├─ models/      User, Board, Membership, Invite, Element, RefreshToken
│     ├─ routes/      auth, users, boards, invites, health
│     ├─ controllers/ thin: parse → service → respond
│     ├─ services/    authService, boardService, inviteService, memberService, elementService
│     ├─ middleware/  auth, requireBoardRole, validate, rateLimit, errorHandler
│     ├─ sockets/     index.js (auth + wiring), boardHandlers, opsHandlers, presenceHandlers,
│     │               roomRegistry.js (in-memory room state), limiter.js
│     └─ utils/       logger, errors (AppError), codes, async
└─ client/
   ├─ .env.example
   └─ src/
      ├─ main.jsx  App.jsx  routes.jsx
      ├─ lib/        api.js (fetch+refresh), socket.js, ids.js, geometry.js, colors.js
      ├─ store/      authStore, boardStore, canvasStore, presenceStore, historyStore, uiStore
      ├─ styles/     tokens.css (DESIGN.md tokens), base.css, glass.css, fonts.js
      ├─ pages/      Landing, Login, Register, Dashboard (/boards), BoardPage, JoinPage, NotFound, Forbidden
      ├─ sections/   landing sections: Nav, Hero, FeatureGrid, HowItWorks, Roles, CtaBand, Footer
      ├─ features/
      │  ├─ auth/  boards/  share/ (invites+members)
      │  ├─ canvas/ engine/ (renderer, viewport, hitTest, spatialIndex, layers)
      │  │          tools/  (select, pen, shapes, text, note, eraser, pan)
      │  ├─ presence/  history/  export/  outline/
      └─ components/ (Button, Dialog, Toast, Tooltip, ColorPicker, Avatar, …)
```

### 7.4 Runtime flows

**A. Join by invite**

```mermaid
sequenceDiagram
  participant U as User (browser)
  participant API as REST API
  participant DB as MongoDB
  U->>API: GET /invites/:code (JWT)
  API->>DB: find invite (valid? not expired/revoked/maxed)
  API-->>U: {boardName, role, ownerName}
  U->>API: POST /invites/:code/join
  API->>DB: upsert membership (keep higher role), inc useCount
  API-->>U: {boardId, role}
  U->>U: navigate /board/:boardId
```

**B. Open board and draw (live)**

```mermaid
sequenceDiagram
  participant A as Client A (editor)
  participant S as Socket.IO server
  participant DB as MongoDB
  participant B as Client B
  A->>S: connect (auth: accessToken)
  A->>S: board:join {boardId}
  S->>DB: membership check + load elements
  S-->>A: ack {role, elements[], presence[], you}
  S-->>B: presence:join
  A->>S: stroke:progress (volatile, ~20/s)
  S-->>B: stroke:progress (ghost stroke)
  A->>S: ops:submit {create stroke}
  S->>S: validate role/schema/limits
  S-->>B: ops:applied {create, rev:1}
  S->>DB: bulkWrite upsert
  S-->>A: ops:ack {accepted}
```

**C. Reconnect**

```mermaid
stateDiagram-v2
  [*] --> Connecting
  Connecting --> Connected: handshake ok + board:join ack
  Connected --> Reconnecting: transport closed
  Reconnecting --> Connecting: backoff 0.5s→10s + jitter
  Connected --> Offline: navigator.onLine=false
  Offline --> Reconnecting: online event
  Connecting --> Rejected: auth/permission error
  Rejected --> [*]
```

On every (re)join the server sends a **full snapshot**; the client replaces its element set, then replays still-unacknowledged local ops (idempotent by `opId`/element `id`).

### 7.5 Environment variables

| Variable | Where | Example / note |
|---|---|---|
| `NODE_ENV` | server | `development` / `production` |
| `PORT` | server | `4000` |
| `MONGODB_URI` | server | **secret** — Atlas SRV string `mongodb+srv://<user>:<password>@<cluster>/<db>`; never committed; Atlas Network Access must allow the developer's IP |
| `JWT_ACCESS_SECRET` | server | **secret**, ≥ 32 random bytes |
| `JWT_REFRESH_SECRET` | server | **secret**, different from access |
| `ACCESS_TOKEN_TTL` | server | `15m` |
| `REFRESH_TOKEN_TTL_DAYS` | server | `7` |
| `CLIENT_ORIGIN` | server | CORS + Socket.IO allowlist, e.g. `http://localhost:5173` |
| `COOKIE_SECURE` | server | `true` in production |
| `LOG_LEVEL` | server | `info` |
| `VITE_API_URL` | client | `http://localhost:4000/api` |
| `VITE_SOCKET_URL` | client | `http://localhost:4000` |

Server **fails fast on boot** if a required variable is missing or a secret is shorter than 32 chars.

---

## 8. Data models

### 8.1 Entity relationships

```mermaid
erDiagram
  USER ||--o{ BOARD : owns
  USER ||--o{ MEMBERSHIP : has
  BOARD ||--o{ MEMBERSHIP : has
  BOARD ||--o{ INVITE : issues
  BOARD ||--o{ ELEMENT : contains
  USER ||--o{ REFRESH_TOKEN : holds
  USER ||--o{ INVITE : creates
```

### 8.2 `users`

| Field | Type | Rules |
|---|---|---|
| `_id` | ObjectId | |
| `email` | String | required, unique, lowercased, trimmed, valid email |
| `passwordHash` | String | bcrypt (cost 12) or argon2id; never returned by API (`select:false`) |
| `displayName` | String | 2–40 chars, trimmed |
| `createdAt`, `updatedAt` | Date | timestamps |

Indexes: `{ email: 1 }` unique.

### 8.3 `refreshtokens`

| Field | Type | Rules |
|---|---|---|
| `userId` | ObjectId → users | |
| `tokenHash` | String | SHA-256 of the opaque token; token itself only in cookie |
| `family` | String | rotation family id; reuse of a rotated token revokes the family |
| `expiresAt` | Date | TTL index `expireAfterSeconds: 0` |
| `revokedAt` | Date? | |
| `userAgent`, `ip` | String? | optional audit |

### 8.4 `boards`

| Field | Type | Rules |
|---|---|---|
| `_id` | ObjectId | |
| `name` | String | 1–80 chars, trimmed |
| `ownerId` | ObjectId → users | indexed |
| `elementCount` | Number | maintained for cap enforcement (≤ 20 000) |
| `lastActivityAt` | Date | bumped on persisted ops, at most once per 10 s |
| `createdAt`, `updatedAt` | Date | |

Indexes: `{ ownerId: 1 }`, `{ lastActivityAt: -1 }`.

### 8.5 `memberships`

| Field | Type | Rules |
|---|---|---|
| `boardId` | ObjectId → boards | |
| `userId` | ObjectId → users | |
| `role` | `'owner' \| 'editor' \| 'viewer'` | exactly one `owner` per board (the creator) |
| `joinedVia` | ObjectId? → invites | |
| `lastOpenedAt` | Date | for dashboard sort |
| `createdAt` | Date | |

Indexes: **unique** `{ boardId: 1, userId: 1 }`; `{ userId: 1, lastOpenedAt: -1 }`.

### 8.6 `invites`

| Field | Type | Rules |
|---|---|---|
| `boardId` | ObjectId | indexed |
| `code` | String | 10 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0/O/1/I), generated with a CSPRNG; **unique** |
| `role` | `'editor' \| 'viewer'` | never `owner` |
| `createdBy` | ObjectId → users | |
| `expiresAt` | Date? | null = never; UI presets 1 d / 7 d / 30 d / never (default 7 d) |
| `maxUses` | Number? | null = unlimited |
| `useCount` | Number | default 0 |
| `revokedAt` | Date? | set on revoke |
| `createdAt` | Date | |

An invite is **valid** iff `!revokedAt && (!expiresAt || expiresAt > now) && (!maxUses || useCount < maxUses)`.
`useCount` increments only when a **new** membership is created or an upgrade happens (re-opening by an existing member does not consume a use).

### 8.7 `elements`

One document per canvas element. Compound key `(boardId, id)` where `id` is client-generated (nanoid, 21 chars) so optimistic UI needs no server round-trip.

**Common fields**

| Field | Type | Notes |
|---|---|---|
| `boardId` | ObjectId | |
| `id` | String | client-generated, unique per board |
| `type` | `'stroke' \| 'shape' \| 'text' \| 'note'` | |
| `z` | Number | client-proposed stacking order; render order = `(z, id)` ascending (D-06, §12.5) |
| `createdBy`, `updatedBy` | ObjectId → users | |
| `rev` | Number | server-incremented on each accepted change; starts at 1 |
| `data` | Object | type-specific, validated by Zod |
| `createdAt`, `updatedAt` | Date | |

Indexes: **unique** `{ boardId: 1, id: 1 }`; `{ boardId: 1, z: 1 }`.

**`data` per type** (all coordinates are **world units**, numbers rounded to 1 decimal)

```jsonc
// type: "stroke"
{ "x": 120, "y": 80,                    // origin offset; moving a stroke only changes x,y
  "points": [0,0, 2.5,1.1, 5,3.4],      // flat [x0,y0,x1,y1,...] relative to origin; ≤ 5000 points
  "color": "#F1F5F9", "width": 4, "opacity": 1 }

// type: "shape"
{ "kind": "rect" | "ellipse" | "line" | "arrow",
  "x": 0, "y": 0, "w": 200, "h": 120,   // rect/ellipse bounding box (w,h may be negative while dragging; normalised on commit)
  "x2": 0, "y2": 0,                      // line/arrow end point relative to (x,y) (rect/ellipse omit)
  "stroke": "#F1F5F9", "strokeWidth": 3, "fill": null | "#FFE066" }

// type: "text"
{ "x": 0, "y": 0, "text": "Hello", "fontSize": 20, "color": "#F1F5F9", "w": null | 300 }  // ≤ 1000 chars

// type: "note"
{ "x": 0, "y": 0, "w": 200, "h": 200, "text": "Idea", "color": "#A8EFCF", "fontSize": 18 }  // ≤ 1000 chars
```

**Note colours (colour-coding, FR-06) and ink colours** are defined once in §13.5 (dark-theme palettes derived from the Space design system): 7 note fills with `#050505` text, 12 ink swatches plus a custom hex picker, default ink `#F1F5F9`.

### 8.8 Constraint summary (single source of truth → `shared/constants.js`)

| Constant | Value |
|---|---|
| `PASSWORD_MIN/MAX` | 8 / 128 (≥ 1 letter and ≥ 1 digit) |
| `DISPLAY_NAME_MIN/MAX` | 2 / 40 |
| `BOARD_NAME_MAX` | 80 |
| `MAX_ELEMENTS_PER_BOARD` | 20 000 |
| `MAX_POINTS_PER_STROKE` | 5 000 |
| `MAX_TEXT_CHARS` (note & text) | 1 000 |
| `MAX_OPS_PER_BATCH` | 100 |
| `MAX_SOCKET_PAYLOAD_BYTES` | 1 MiB (`maxHttpBufferSize`) |
| `MAX_MEMBERS_PER_BOARD` | 50 |
| `WORLD_LIMIT` | ±50 000 |
| `ZOOM_MIN/MAX` | 0.1 / 4 |
| `CURSOR_THROTTLE_MS` | 40 (≈ 25 Hz) |
| `STROKE_PROGRESS_MS` | 50 |
| `PREVIEW_THROTTLE_MS` | 50 |
| `OP_FLUSH_MS` | 50 (client batching window) |
| `SOCKET_RATE` | 100 ops/s sustained, burst 300; 60 volatile events/s |
| `CURSOR_IDLE_HIDE_MS` | 5 000 |
| `UNDO_DEPTH` | 100 |
| `INVITE_CODE_LENGTH` | 10 |
| `RECONNECT_BACKOFF` | 500 ms → ×2 → 10 s max, ±30 % jitter |

---

## 9. Module specifications

**Template for every module:** Covers · Depends on · Phase · Purpose · Functional rules · Tasks (B = backend, F = frontend, S = shared/infra) · Edge cases · Acceptance criteria · Exit criteria.
Rule IDs (`M3-07`) are stable and can be quoted in commits and tests.

---

### M0 — Project foundation & tooling

**Covers:** NFR-08, NFR-03 (secrets), DR-11, DR-12 · **Depends on:** — · **Phase:** P0

**Purpose.** A project anyone can set up and run in < 10 minutes (Node.js plus an Atlas connection string), with style and secret hygiene from day one. Builds on the existing `client/` scaffold (C-7); no Docker, no GitHub/CI (C-1, C-2).

**Functional rules**

* M0-01 npm-workspaces monorepo. `client` already exists; M0 adds `server` and `shared`, sets root `workspaces` to `["client","server","shared"]`, and extends root scripts: `dev` (both apps), `build`, `lint`, `test`, `format`.
* M0-02 ESLint + Prettier shared config, run through npm scripts. Husky / lint-staged / commitlint are **deferred** (they need a git repo — C-2).
* M0-03 `.gitignore` is created now (excludes `.env*` except `.env.example`, `node_modules`, `dist`, `coverage`) so the project is clean whenever git is introduced. Secret scanning is deferred (C-2); until then secrets live only in untracked `.env` files.
* M0-04 **No Docker, no local MongoDB.** `server/src/config/db.js` connects to **MongoDB Atlas** using `MONGODB_URI` from `.env`; `server/src/config/env.js` validates env at boot with Zod and exits with a clear message otherwise. Creating the Atlas cluster, DB user and IP allow-list is **not** part of M0 — it is documented in `SETUP.md` and done by the team when M1 starts (C-3). Mongoose creates collections/indexes on first connect (`autoIndex`).
* M0-05 Express app skeleton: `helmet`, `cors` (origin allowlist), JSON body limit 100 kB, `pino-http` logging, central error handler returning the standard error shape (§10.1), `GET /api/health` → `{status:"ok", db:"up|down", uptime}`.
* M0-06 Socket.IO server attached to the same HTTP server; CORS identical to REST; `maxHttpBufferSize` 1 MiB; `perMessageDeflate` **disabled** (M14: measured, it made volatile cursor/preview messages drop far more often; see the M14 status block).
* M0-07 Graceful shutdown on `SIGTERM/SIGINT`: stop accepting connections, flush pending element writes (M10), close Mongo, exit.
* M0-08 Router shell and error boundary on top of the existing Vite React app. Design tokens and global styles are delivered by **M17** — do not duplicate them here.
* M0-09 **Deferred (C-2):** no CI or GitHub Actions. `npm run lint` and `npm test` are run locally.
* M0-10 `README.md` with prerequisites (Node.js + an Atlas cluster only), setup steps, scripts, folder map. `CONTRIBUTING.md` is deferred together with §17.4.

**Tasks**

- [x] S0.1 Initialise repo, workspaces, root scripts
- [x] S0.2 ESLint/Prettier + npm scripts
- [x] S0.3 `.gitignore`, `.env.example` (server, client)
- [x] B0.1 Express skeleton, env validation, logger, error handler, health route
- [x] B0.2 Atlas connection module with retry/backoff (no Docker)
- [x] B0.3 Socket.IO bootstrap + graceful shutdown hook
- [x] F0.1 Router shell + ErrorBoundary on the existing Vite app (tokens → M17)
- [x] S0.4 `shared/` package (constants, events enum, role helpers) consumed by both apps
- [ ] ~~S0.5 CI workflow~~ — deferred (C-2)

**Edge cases.** Missing env var → fail fast; Atlas unreachable or IP not allow-listed → retry with backoff, `/health` shows `db:"down"`, clear log message; port in use → clear error.

**Acceptance criteria.** Copy `.env.example` to `.env` (with an Atlas URI once M1 starts) + `npm install` + `npm run dev` → client and server both start; `GET /api/health` returns ok (`db` reports `up` or `down` honestly); `npm run lint` passes; `.env` is git-ignored.

**Exit criteria.** Every team member can run the project locally from `README.md`. (Commit-history evidence for the mid-point review starts when git is introduced — R13.)

**Implementation status — ✅ done (2026-10-02).** Notes for later modules:
* `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` are **optional outside production** until M1; M1 must make them required (and add the Atlas steps from `docs/SETUP.md`). `/api/health` reports `db: "not_configured" | "up" | "down"`.
* Installed versions: Express 5, Zod 4, Mongoose 9, Socket.IO 4, Vitest 5, ESLint **9** (pinned: `eslint-plugin-react` does not support ESLint 10 yet), Prettier 3.
* The graceful-shutdown coordinator (`server/src/utils/shutdown.js`) runs hooks by phase: 10 = stop accepting connections, **30 = flush pending element writes (M10 registers here)**, 90 = close the database.
* Socket.IO is bootstrapped with no handlers; M1 adds handshake JWT auth, M8 adds board/ops events.
* `shared/` exports `constants.js` (PRD §8.8), `roles.js` (`can`, `roleAtLeast`, permission matrix §3.2) and `events.js` (§11 event names). Zod schemas are added by the modules that need them.
* Verification: `npm run check` (ESLint + Prettier + 30 tests) passes; `npm run build` passes; `npm run dev` serves the client on :5173 and the server on :4000 with the client reading `/api/health` through CORS. Windows cannot deliver a graceful SIGINT to a Node child, so shutdown ordering is covered by unit tests rather than a signal test.

---

### M1 — Authentication & user profile

**Covers:** DR-01, DR-02, DR-03, NFR-03 · **Depends on:** M0 · **Phase:** P1

**Purpose.** Establish identity for REST and sockets. Everything else is gated on a verified user.

**Functional rules**

* M1-01 **Register** with `email`, `password`, `displayName`. Email unique (case-insensitive). Password policy §8.8. Passwords hashed (bcrypt cost 12); hash never leaves the server. Returns `{user, accessToken}` and sets refresh cookie.
* M1-02 **Login** with email+password; generic failure message `Invalid email or password` (no user enumeration); constant-time compare; response as register.
* M1-03 **Access token:** JWT HS256, 15 min, claims `{sub: userId, name?}` (no role — roles are per board). Sent as `Authorization: Bearer`. Held **in memory** on the client (not localStorage).
* M1-04 **Refresh token:** opaque 256-bit random, stored hashed (§8.3), httpOnly + `SameSite=Strict` + `Secure` (prod) cookie, path `/api/auth`, 7 days. `POST /auth/refresh` **rotates** it and returns a new access token. Reuse of a rotated token revokes the whole family and forces login.
* M1-05 **Logout** revokes the current refresh token and clears the cookie; client wipes memory state and disconnects the socket.
* M1-06 `GET /users/me` returns profile; `PATCH /users/me` updates `displayName` (and optionally password with `currentPassword`). A display-name change propagates to live presence on next join (and via `presence:update` if connected — Could).
* M1-07 **`authenticate` middleware** verifies the access token for every protected route → `req.user`; 401 with code `UNAUTHENTICATED` / `TOKEN_EXPIRED`.
* M1-08 **Client auth bootstrap:** on app load call `/auth/refresh` once; show a splash until resolved; then route to Dashboard or Login. `api.js` transparently retries a request once after a 401 `TOKEN_EXPIRED` by refreshing (single-flight to avoid refresh stampedes).
* M1-09 Rate limit: login/register **10 req / 15 min per IP+email**; refresh 60 / 15 min per IP.
* M1-10 Socket authentication: handshake `auth: { token }` verified by Socket.IO middleware; invalid → `connect_error` with code. Token expiry during a session: client refreshes and reconnects with the new token; server does not drop a healthy socket merely because the original token aged (re-validation occurs on reconnect and on each `board:join`).

**Tasks**

- [x] B1.1 `User` + `RefreshToken` models, indexes
- [x] B1.2 `authService` (register, login, refresh/rotate, logout, family revoke)
- [x] B1.3 `authenticate` middleware, error codes, rate limiters
- [x] B1.4 Routes + Zod validators: `/auth/*`, `/users/me`
- [x] B1.5 Socket auth middleware (shared verify function)
- [x] F1.1 `authStore`, `api.js` with single-flight refresh + 401 retry
- [x] F1.2 Login & Register pages (inline field errors, disabled-while-submitting, show/hide password, `autocomplete` attrs)
- [x] F1.3 Route guards (`<RequireAuth>`), return-to-URL after login (needed for `/join/:code`)
- [x] F1.4 Profile (display name + password) - built as a plain page /profile; becomes a dialog in M17

**Edge cases.** Duplicate email race (rely on unique index; map E11000 → `EMAIL_TAKEN`) · clock skew on expiry · cookie blocked → show actionable error · multiple tabs refreshing simultaneously (cookie rotation race → one tab may get `REFRESH_REUSED`; mitigate with 10 s grace window for the immediately previous token) · very long/unicode display names (trim, length check by code points).

**Acceptance criteria**

* Given valid details, when registering, then an account is created, the user lands on the Dashboard, and the DB contains only a password hash.
* Given wrong password, when logging in, then the message is generic and no token is issued.
* Given an expired access token and valid refresh cookie, when any API is called, then the client refreshes silently and the call succeeds.
* Given a refresh token reused after rotation, then all family tokens are revoked and the next call requires login.
* Given no/invalid token, when calling any protected endpoint or opening a socket, then it is rejected (supports AC-12).

**Implementation status — ✅ done and verified (2026-10-02).**
* **Server:** `models/{User,RefreshToken}`, `services/authService.js` (register, login, refresh with rotation + reuse detection + 10 s grace, logout, profile/password change), `controllers/authController.js`, `routes/{auth,users}.js`, `middleware/{authenticate,validate,guards,rateLimit}.js`, `utils/{tokens,cookies}.js`, socket handshake auth in `sockets/index.js`. Env now **requires** `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` outside tests; `BCRYPT_COST` added (≥ 10 in production).
* **Shared:** `shared/src/schemas/auth.js` (register/login/profile Zod schemas + `fieldErrors`) used by both the server and the client forms.
* **Client:** `lib/api.js` (in-memory access token, single-flight refresh, one retry on `TOKEN_EXPIRED`/`UNAUTHENTICATED`), `lib/redirect.js` (open-redirect-safe `?next=`), `store/authStore.js` (Zustand), pages Login / Register / Profile / Boards (placeholder for M4), `RequireAuth` guard. UI is functional and unstyled until M17.
* **Decisions beyond the spec:** (1) refresh tokens are stored as an **HMAC-SHA256 keyed with `JWT_REFRESH_SECRET`**; (2) `refresh` within the grace window returns an access token but sets **no** cookie (the winning tab already did); (3) an extra per-IP cap (50 / 15 min) on login+register so rotating emails cannot dodge the per-IP+email limit; (4) a password change revokes **all** the user's sessions and starts a fresh one for the caller; (5) auth routes answer `503 DB_UNAVAILABLE` instead of hanging when Atlas is unreachable (the guard runs before body validation); (6) validation errors return one message per field.
* **Verified:** `npm run check` passes (client 30, server 66 + 24 DB-integration tests skipped, shared 20 tests; lint and format clean). Smoke-tested with an unreachable database: health reports `db: "down"`, auth routes 503, `/users/me` 401, foreign Origin on `/auth/refresh` 403, route guard redirects `/boards` → `/login?next=%2Fboards`, inline validation and server-error display work in the browser.
* **Database tests:** the 24 integration tests in `server/test/auth.int.test.js` (register/login/rotation/reuse/grace window/logout/password change) were run against the Atlas test database `boardly_test` and all pass.

---

### M2 — Board (room) management

**Covers:** FR-01, DR-06 · **Depends on:** M1 · **Phase:** P1

**Purpose.** Create/read/rename/delete boards and establish ownership.

**Functional rules**

* M2-01 `POST /boards {name}` creates the board **and** an `owner` membership in one operation (transaction or compensating cleanup). Returns the board with `role:"owner"`. Default name `Untitled board` if empty.
* M2-02 `GET /boards/:id` returns board metadata + the caller's role; **404 for non-members** (do not reveal existence).
* M2-03 `PATCH /boards/:id {name}` — owner only.
* M2-04 `DELETE /boards/:id` — owner only; cascades to memberships, invites, elements; live room receives `board:deleted` and clients are ejected with a message.
* M2-05 `POST /boards/:id/leave` — editor/viewer only; owner gets 400 `OWNER_CANNOT_LEAVE`.
* M2-06 Every board-scoped route uses `requireBoardRole(minRole)` middleware (loads membership once, attaches `req.membership`).
* M2-07 `lastActivityAt` updated on creation; later by M10.
* M2-08 UI: *New board* dialog (name input, Enter to submit); board page header shows editable name for owner (inline edit, Esc cancels, Enter saves; visible "Saved" feedback), static for others.
* M2-09 Delete confirmation requires typing the board name (D-19). Leave confirmation is a simple confirm.

**Tasks**

- [x] B2.1 `Board`, `Membership` models + indexes
- [x] B2.2 `boardService` (create w/ owner membership, get, rename, delete cascade, leave)
- [x] B2.3 `requireBoardRole` middleware + role ordering helper (`viewer < editor < owner`)
- [x] B2.4 Routes + validators
- [x] F2.1 New-board dialog, board-name inline edit, delete/leave dialogs
- [x] F2.2 Board route loader (`/board/:id`) with 403/404/loading/error states

**Edge cases.** Duplicate names allowed · rename to whitespace → validation error · deleting while others are connected (broadcast + eject) · delete interrupted midway (order: elements → invites → memberships → board; idempotent retry) · owner deletes account (not supported in this release).

**Acceptance criteria**

* Given a logged-in user, when they create a board, then it exists, they are `owner`, and it opens immediately (**FR-01**).
* Given a non-member, when they request a board by id, then they receive 404.
* Given an editor, when they call `PATCH`/`DELETE`, then 403.
* Given the owner deletes a board with a second user connected, then that user is shown "This board was deleted" and returned to the Dashboard. *(The live part needs sockets — built in M8; the service already calls a `realtime.boardDeleted` hook for it.)*

**Implementation status — ✅ done and verified (2026-10-02).**
* **Server:** `models/{Board,Membership}`, `services/boardService.js` (create, get, rename, delete, leave), `middleware/boardAccess.js` (`requireBoardAccess(action)`), `controllers/boardController.js`, `routes/boards.js`; new per-user rate limit `boardCreate` (30 boards / hour). Routes: `POST /api/boards`, `GET|PATCH|DELETE /api/boards/:boardId`, `POST /api/boards/:boardId/leave`.
* **Shared:** `schemas/board.js` (`createBoardSchema`, `renameBoardSchema`, `isObjectId`).
* **Client:** `lib/boards.js`, `components/ConfirmDialog.jsx` (native `<dialog>`, optional type-to-confirm), `features/boards/{NewBoardForm,RenameBoardForm}`, `pages/BoardPage.jsx` (loading / not-found / error / ready states). UI is functional and unstyled until M17. `docs/CODE_GUIDE.md` explains the structure in plain language.
* **Decisions beyond the spec:** (1) access is checked with the shared permission table via `requireBoardAccess(action)` — one source of truth — instead of a separate `requireBoardRole(minRole)`; (2) create uses **compensating cleanup** (board is removed if the owner membership fails) rather than a transaction, to stay simple; (3) delete removes the **board document first, then memberships** (the PRD's order could strand a visible board nobody can reach); leftover memberships are harmless and are cleaned up when next touched; (4) opening a board also records `lastOpenedAt` (used by the M4 dashboard); (5) `realtime` hooks (`boardRenamed`, `boardDeleted`, `memberLeft`) are no-ops until M8; (6) `fileParallelism: false` for server tests because the integration files share one test database.
* **Hooks for later modules:** M3 adds `Invite.deleteMany({ boardId })` and M10 adds `Element.deleteMany({ boardId })` to `deleteBoard` (marked in the code).
* **Verified:** `npm run check` passes (client 38, server 143, shared 28 tests — none skipped). Database tests ran against Atlas `boardly_test`. End-to-end in the browser against the real `boardly` database: register → create (default name "Untitled board") → rename (trimmed, persists across reload) → delete only after typing the exact name → old URL shows "Board not found"; a second user got an identical 404 for read/rename/delete/leave, and 401 without a token. The smoke-test accounts were removed afterwards.

---

### M3 — Invites, membership & permissions

**Covers:** FR-02, FR-03, DR-04, DR-05 · **Depends on:** M2 · **Phase:** P1 (REST + UI), P4 (live enforcement hardening in M8)

**Purpose.** Invite-based access with edit/view-only roles; the access-control backbone for REST **and** sockets.

**Functional rules**

* M3-01 **Create invite** (owner): `POST /boards/:id/invites {role: editor|viewer, expiresInDays?: 1|7|30|null, maxUses?: n|null}` → `{code, link, role, expiresAt, maxUses}`. Default expiry 7 d. Code per §8.6.
* M3-02 **List invites** (owner) with `useCount`, status (`active|expired|revoked|exhausted`). **Revoke** = set `revokedAt`; already-joined members **keep access** (revoking an invite does not remove members).
* M3-03 **Preview** `GET /invites/:code` (authenticated): returns `{boardName, ownerName, role, valid:true}` or 404/410 (`INVITE_INVALID|EXPIRED|REVOKED|EXHAUSTED`). Never returns board content.
* M3-04 **Redeem** `POST /invites/:code/join`: validates the invite; if not a member → create membership with invite role and `useCount++`; if already a member → keep the **higher** role, no use consumed (D-03); owner redeeming own code → no-op. Responds `{boardId, role}`.
* M3-05 **Join by room code:** `POST /join {code}` (same logic; code normalised: uppercase, strip spaces/dashes/`O→0` confusables not applicable because alphabet excludes them).
* M3-06 Rate limit join/preview: **20 / 10 min per user** (anti brute-force); failed attempts logged.
* M3-07 **Members:** `GET /boards/:id/members` (all roles) → `{userId, displayName, role, online?}`; `PATCH /boards/:id/members/:userId {role}` (owner; cannot target owner; roles `editor|viewer`); `DELETE /boards/:id/members/:userId` (owner; not self-owner).
* M3-08 **Live effects:** role change → server updates the in-memory socket role and emits `member:role-changed` to that user's sockets (UI switches to read-only/edit mode instantly, no reload). Removal → `member:removed`, server forces the socket out of the room.
* M3-09 **Server-side enforcement is the contract:** REST via `requireBoardRole`; sockets via per-event role checks (M8). The UI hides/disables controls but is never the control.
* M3-10 **UI — Share dialog** (owner only): role selector (Editor / Viewer, with one-line descriptions), expiry select, optional max uses, *Create link*; list of active invites with copy-link, copy-code, revoke; **Members tab** with role dropdown and remove button; each action gives toast feedback.
* M3-11 **UI — Join page** `/join/:code`: shows board name, who invited, role you'll get, *Join board* button; on invalid/expired shows a clear message and a link back; if unauthenticated → login → return to this URL (M1-F1.3).
* M3-12 Dashboard also has *Join with code* input (M4).

**Tasks**

- [x] B3.1 `Invite` model, code generator (CSPRNG, retry on collision)
- [x] B3.2 `inviteService` (create/list/revoke/preview/redeem) with validity function
- [x] B3.3 `memberService` (list, change role, remove) + hooks to emit socket events
- [x] B3.4 Routes, validators, join rate limiter
- [x] F3.1 Share dialog (Invites tab + Members tab)
- [x] F3.2 Join page + Dashboard "Join with code"
- [ ] F3.3 Role badge component (Owner/Editor/Viewer) used across UI - *deferred to M17 (roles are shown as plain text until the design system exists)*
- [x] S3.1 Shared role helpers (`can(role, action)` table from §3.2) used by client and server

**Edge cases.** Two users redeem the last use simultaneously (atomic `findOneAndUpdate` with `$expr`/condition on `useCount < maxUses`) · invite for a deleted board → 404 · member count cap (50) → `BOARD_FULL` · owner downgrades the only other editor mid-stroke (server rejects subsequent ops; client rolls back via resync) · same user redeems viewer link after editor link (stays editor).

**Acceptance criteria**

* **AC-01:** Given a valid link/code, when opened, then the user is admitted with exactly the invite's role (editor invite → can draw; viewer invite → cannot).
* Given an expired/revoked/exhausted code, then admission is refused with a specific message.
* Given the owner changes a viewer to editor while they are connected, then their toolbar becomes active without reload.
* Given the owner removes a member while connected, then that user is ejected and cannot rejoin without a new invite.
* Given an editor attempts any invite/member endpoint, then 403.

**Implementation status — ✅ done and verified (2026-10-02).**
* **Shared:** `schemas/invite.js` (`createInviteSchema`, `joinByCodeSchema`, `changeRoleSchema`, `normalizeInviteCode`, `isInviteCode`).
* **Server:** `models/Invite.js` (with the single `inviteStatus()` rule), `utils/inviteCode.js` (CSPRNG, 10 chars), `services/{inviteService,memberService,realtime}.js`, `controllers/{invite,member}Controller.js`, `routes/invites.js` + member/invite routes in `routes/boards.js`, `join` rate limiter (20 / 10 min per user). Using an invite is **atomic**: one conditional database update re-checks "not revoked, not expired, uses left" at the moment of use, so two people racing for the last use cannot both get in.
* **Client:** `lib/{invites,members,clipboard}.js`, `components/Modal.jsx` (`ConfirmDialog` now builds on it), `features/share/{ShareDialog,InvitesPanel,MembersPanel}`, `features/boards/JoinWithCodeForm`, `pages/JoinPage.jsx` (inside `RequireAuth`, so signed-out visitors log in and return). UI is functional and unstyled until M17.
* **Decisions beyond the spec:** (1) owner invite management lives under the board — `DELETE /api/boards/:boardId/invites/:inviteId` instead of `DELETE /api/invites/:inviteId` — so the same access check applies and an owner can only revoke invites of their own board; (2) removing a member does **not** revoke the link they used, so a removed person can rejoin with a still-active invite (the owner is told to revoke the link; the PRD wording "cannot rejoin without a new invite" is met only once that link is revoked); (3) the preview reveals the board's id only to people who are already members; (4) invite codes are masked in request logs (`/invites/[code]`); (5) `realtime.memberRoleChanged` / `memberRemoved` hooks are called but are no-ops until M8 (the live "toolbar becomes active without reload" and "ejected while connected" criteria need sockets); (6) a failed attempt (unknown or unusable code) is logged without the code; (7) a role badge component is deferred to M17.
* **Verified:** `npm run check` passes (client 49, server 221, shared 42 tests — none skipped; M3 database tests ran against Atlas `boardly_test`). End-to-end in the browser against the real `boardly` database with an owner and a second user: create viewer + editor invites → signed-out visitor is sent to log in and back to `/join/CODE` → registers → sees board name / owner / role → joins as **Viewer** (only "Leave board" offered; the server returned 403 for create-invite, list-invites, rename, delete, self-promotion and removing the owner) → typed the editor code in lowercase with a dash → upgraded to **Editor** → owner changed the role, removed the member (with confirmation) and revoked an invite → a newcomer opening the revoked link got `410 INVITE_REVOKED`. The server log shows only `/invites/[code]`. Test data was removed afterwards.

---

### M4 — Dashboard (board list)

**Covers:** FR-10 · **Depends on:** M2, M3 · **Phase:** P1

**Purpose.** Landing screen after login: all boards the user owns or has joined.

**Functional rules**

* M4-01 `GET /boards?filter=all|owned|joined&q=&limit=20&cursor=` → items `{id, name, role, ownerName, memberCount, lastActivityAt, lastOpenedAt}` sorted by `lastOpenedAt` desc (fallback `lastActivityAt`). Cursor pagination.
* M4-02 Visiting a board updates `lastOpenedAt` (once per join).
* M4-03 UI: card grid (list on narrow screens); tabs *All / Owned / Joined*; search box (debounced 250 ms); role badge on each card; empty state with a clear *Create your first board* call-to-action; skeleton loaders; error state with retry.
* M4-04 Card actions: *Open* (click/Enter), *Rename*/*Delete* (owner), *Leave* (member). Menu keyboard-operable.
* M4-05 Header: *New board*, *Join with code*, profile menu (name, logout).
* M4-06 *(Could)* Thumbnail preview generated client-side on leaving a board (`PUT /boards/:id/thumbnail`, small WebP ≤ 40 kB).

**Tasks**

- [x] B4.1 Aggregation/query for memberships joined with boards + owner name + member counts (indexed, no N+1)
- [x] B4.2 Route + validator + pagination
- [x] F4.1 Dashboard page, tabs, search, cards, empty/loading/error states
- [x] F4.2 Card actions (Open / Rename / Delete / Leave) wired to the M2 endpoints - *built as always-visible buttons instead of a menu, and without the undo toast (see status below)*

**Edge cases.** User with 0 boards · 500+ boards (pagination) · board deleted elsewhere while list is open (404 on open → toast + refresh) · very long names (ellipsis + tooltip).

**Acceptance criteria (AC-10).** Given a user owns two boards and has joined one, when they open the Dashboard, then all three appear with correct role badges, and *Owned* / *Joined* tabs filter correctly.

**Implementation status — ✅ done and verified (2026-10-02).**
* **Shared:** `schemas/boardList.js` (`listBoardsQuerySchema`: `filter` all/owned/joined, `q` ≤ 80 chars, `limit` 1–50 default 20, `cursor`).
* **Server:** `GET /api/boards` → `services/boardListService.js` (one aggregation pipeline: memberships → boards → optional name search → sort → cursor → one page, then owner name and member count only for the rows on that page, so there is no query per board), `utils/cursor.js` (opaque cursor = last board's open time + membership id; invalid cursors → 400). Order is `lastOpenedAt` desc with `_id` as tie-break, so paging never skips or repeats a board even when boards are opened between requests. Search text is escaped (taken literally) and only plain text is accepted.
* **Client:** `lib/boards.js` (`listBoards`, `appendUnique`), `hooks/useDebouncedValue.js` (250 ms), `features/dashboard/{useBoardList,BoardCard}`, `features/boards/{DeleteBoardDialog,LeaveBoardDialog}` (now shared with `BoardPage`), `pages/Boards.jsx` (tabs, search, cards, "Show more", loading / empty / error states, "New board" and "Join with a code" pop-ups, account bar). Late answers from an older tab/search are discarded.
* **Decisions beyond the spec:** (1) sorted by the user's own `lastOpenedAt` only — every membership has one, so the PRD's "fallback `lastActivityAt`" is never needed; (2) card actions are **always-visible buttons** (fully keyboard-operable) instead of a menu — M17 can turn them into a menu; (3) the **undo toast for Leave was not built**: leaving already asks for confirmation, and an undo would need a delayed request that is lost if the tab closes; (4) skeleton loaders are a plain "Loading your boards..." status until M17; (5) a card whose board was deleted elsewhere handles the 404 as "already gone" and simply drops off the list; (6) `server`'s dev script now uses `node --watch-path=./src` — plain `--watch` also watched `node_modules` and restarted the server in the middle of a request.
* **Note:** Express 5 does not turn `?q[$ne]=x` into an object (it is read as an unrelated key and ignored), so query-string operator injection is not possible; the schema would reject an object anyway.
* **Verified:** `npm run check` passes (client 56, server 270, shared 48 tests — none skipped; 25 database tests for the list ran against Atlas `boardly_test`, including AC-10). End-to-end in the browser against the real `boardly` database with 25 boards: empty state with call-to-action → first page of 20 + "Show more" → 25, no duplicates → Owned / Joined tabs → case-insensitive search that fires no requests while typing, with `a.b` treated literally and a "No boards match" message → Rename, Delete (locked until the exact name is typed) and Leave from the cards, all saved on the server → "New board" pop-up opens the new board, which is then first in the list → bad room code shows an inline error → a card for a board deleted elsewhere is removed cleanly. Test data was removed afterwards.

---

### M5 — Canvas engine (viewport & rendering)

**Covers:** FR-04 (foundation), DR-07, NFR-01, NFR-06 · **Depends on:** M0 · **Phase:** P2

**Purpose.** A fast, correct, tool-agnostic drawing surface. This is the technical heart of the product — invest here.

**Functional rules**

* M5-01 **Layers (stacked, same size):**
  1. *Static canvas* — all committed elements, redrawn only when the element set or viewport changes.
  2. *Overlay canvas* — in-progress local stroke/shape, remote ghost strokes, selection handles, marquee, eraser ring. Cleared/redrawn every frame while active.
  3. *DOM overlay* — remote cursors/labels (M9), text editor `<textarea>` (M6/M7), tooltips.
* M5-02 **Render loop:** `requestAnimationFrame`-driven with a **dirty flag**; never draw outside rAF; skip frames when nothing changed.
* M5-03 **Coordinate system:** world coordinates for all data; viewport `{panX, panY, zoom}`; helpers `screenToWorld`, `worldToScreen`. All pointer input converted immediately. **Zoom about the cursor** (wheel/pinch); pan via Space+drag, middle-mouse, two-finger drag, or *Hand* tool; zoom 10 %–400 %; zoom controls (+ / − / fit / 100 %).
* M5-04 **HiDPI:** canvas backing store = CSS size × `devicePixelRatio` (capped at 2 for performance); `ResizeObserver` keeps it in sync with the container.
* M5-05 **Static-layer caching:** while only the viewport pans, reuse a cached bitmap where feasible (Could); at minimum cull to elements intersecting the visible world rect.
* M5-06 **Spatial index** (uniform grid or R-tree) of element bounding boxes for (a) viewport culling and (b) hit-testing/eraser queries in O(visible) rather than O(all). Updated incrementally on create/update/delete.
* M5-07 **Element renderers** (pure functions `drawStroke/Shape/Text/Note(ctx, el)`): strokes use midpoint quadratic smoothing with round caps/joins; shapes honour stroke/fill; text uses word-wrapped `fillText` with a cached measure; notes draw a rounded rect + subtle shadow + wrapped text (auto font-fit not required).
* M5-08 **Input:** Pointer Events only (`pointerdown/move/up/cancel`), `setPointerCapture`, `touch-action: none` on the canvas, `getCoalescedEvents()` for smooth strokes, pen pressure ignored in v1 (constant width). Prevent page scroll/zoom gestures inside the canvas; allow two-finger pan/pinch.
* M5-09 **Render order:** ascending `(z, id)`.
* M5-10 **Hit-testing:** point-in-shape tests with a screen-space tolerance (≈ 6 px converted to world units) — stroke by distance to polyline segments; rect/ellipse by edge and (if filled) interior; text/note by bounding rect.
* M5-11 **Performance budget:** pointer-move → pixels drawn within one frame; static redraw of 5 000 elements (visible subset) < 12 ms on a mid-tier laptop; no per-frame allocations in hot paths.
* M5-12 **Engine API** (framework-agnostic class, consumed by a thin React wrapper): `setElements`, `upsert(el)`, `remove(id)`, `setViewport`, `render()`, `hitTest(pt)`, `queryRect(rect)`, `toDataURL/ exportBounds()`, event emitter for pointer gestures.
* M5-13 **Canvas appearance** follows §13.0.7: black workspace, dot grid, default ink `#F1F5F9`. No blur/glass on the drawing surface itself (performance).

**Tasks**

- [x] F5.1 `CanvasEngine` class: layers, rAF loop, dirty flag, resize/DPR handling
- [x] F5.2 Viewport math + pan/zoom input (wheel, pinch, space-drag, buttons) + zoom UI
- [x] F5.3 Spatial index + culling
- [x] F5.4 Element renderers (stroke, shape, text, note)
- [x] F5.5 Hit-test module with unit tests
- [x] F5.6 React `<Whiteboard>` wrapper (mount/unmount, ref API, no re-render per frame)
- [x] F5.7 Perf harness: seed 5 000 / 20 000 elements, FPS overlay (dev only)

**Edge cases.** Window resize mid-stroke · browser zoom changes DPR · pointer leaves window while drawing (capture keeps stream; `pointercancel` commits or discards deterministically) · Safari touch quirks (use `touch-action`, test on real iPad) · extreme zoom (line widths scale with zoom; clamp min on-screen width 1 px) · negative-size shapes · empty board.

**Acceptance criteria.** Draw continuously with a 5 000-element board at ≥ 55 fps (desktop); pan/zoom stay smooth; zoom keeps the point under the cursor fixed; strokes remain crisp on a HiDPI display; touch drawing works on a tablet with no page scroll.

**Implementation status — ✅ built and verified (2026-10-02), with the caveats below.**
* **Engine** (`client/src/features/canvas/engine/`, no React inside): `viewport.js` (pure pan/zoom/fit maths, board limit ±50 000, zoom 10–400 %), `geometry.js` (rectangles, distances, bounding boxes, draw order), `spatialIndex.js` (512-unit grid + an "always check" list for huge elements), `hitTest.js`, `textLayout.js` (word-wrap, ellipsis, cached measuring), `renderers.js` (stroke with midpoint smoothing, shapes, text, notes, grid), `theme.js` (the single place for canvas colours, from DESIGN.md §13.0.7), `CanvasEngine.js` (static + overlay canvases, dirty flag + one `requestAnimationFrame` per change, DPR ≤ 2, events `viewport` / `pointer`), `input.js` (Pointer Events, wheel, pinch, Space/middle-mouse/Hand pan, +/−/0/1 keys, ignores keys while typing).
* **React:** `features/canvas/Whiteboard.jsx` (creates the engine once, `ResizeObserver`, never re-renders per frame), `ZoomControls.jsx`; the board page now shows the real canvas (empty until M6/M10). Dev-only `/_canvas` lab (excluded from production builds) seeds 100 / 5 000 / 20 000 elements and times redraws.
* **Pointer contract for M6:** `engine.on("pointer", e)` with `phase` = `down | move | up | cancel | hover`, `world` / `screen` / `points` (coalesced, in world units). `cancel` is sent when a second finger lands or the browser cancels the pointer — tools must drop the gesture in progress. The Hand tool = `engine.setPanMode(true)`; tools draw temporary things with `engine.setOverlayPainter(...)`.
* **Decisions beyond the spec:** (1) plain wheel / trackpad scroll **pans**, Ctrl/Cmd + wheel and trackpad pinch **zoom** (PRD Appendix A); (2) sticky notes have **square corners** per DESIGN.md (the PRD text said "rounded"); (3) the note shadow is a cheap offset dark rectangle, not a canvas blur; (4) "Fit" never zooms past 100 %; (5) elements under 0.5 px on screen are skipped, and stroke points closer than ¾ px are skipped when drawing; (6) all grid dots are filled in one path (the first version used one `fillRect` per dot and cost ~9 ms at 40 % zoom); (7) `hover` events are emitted when no button is pressed (M9 will use them for live cursors).
* **Measured performance** (dev lab, Chromium in the app's browser pane, canvas 1264 × 560, DPR 1, 120 redraws while panning after a warm-up; times are the engine's drawing time per redraw, measured directly rather than through animation frames):

  | Elements | View | Drawn | Median | Average | p95 |
  |---|---|---:|---:|---:|---:|
  | 5 000 | 100 % | 59 | 0.3 ms | 2.9 ms | 0.9 ms |
  | 5 000 | 40 % | 311 | 1.2 ms | 5.7 ms | 3.0 ms |
  | 5 000 | whole board (10 %) | 4 236 | 4.6 ms | 8.5 ms | 29.7 ms |
  | 20 000 | 100 % | 208 | 0.6 ms | 1.0 ms | 1.5 ms |
  | 20 000 | 40 % | 1 171 | 4.0 ms | 32.6 ms | 330 ms |
  | 20 000 | whole board (10 %) | 16 678 | 25.5 ms | 47.7 ms | 157 ms |

  The M5-11 target (5 000 elements < 12 ms) is met on **median and average** in every view; **p95 spikes** (GC pauses, a throttled hidden pane) exceed it when thousands of elements are on screen at once, and redrawing the *entire* 20 000-element board at once is above budget (≈ 25 ms median).
* **Verified:** `npm run check` passes (client 170, server 270, shared 48 tests — none skipped; the engine is covered by unit tests with a recording fake canvas). In the browser: renders (opaque black background, grid, elements — checked at pixel level); Ctrl+wheel zoom, in and out, kept the board point under the cursor with **zero drift**; plain wheel pans and the page does not scroll; Space-drag and middle-mouse pan without sending tool events; a normal drag reaches tools in world coordinates; a two-finger pinch doubled the zoom and a second finger cancels a drawing in progress; +/−/0/1 work and are ignored while typing in a text box; zoom buttons stop at 10 % and 400 %; the canvas follows window resizes and its backing store is exactly CSS size × pixel ratio (1.5 in the test) so it stays sharp on high-resolution screens.
* **Not verified / left for later:** (a) a real ≥ 55 fps *drawing* test needs the pen tool (M6); (b) touch behaviour was exercised with synthetic pointer events only — **a real tablet / iPad / Safari pass is still to do**; (c) the optional cached-bitmap-while-panning optimisation (M5-05, *Could*) is not built — it is the obvious next step if whole-board views of very large boards need to be smoother; (d) the DOM overlay layer (remote cursors, text editor) is added by M9 / M6 / M7.

---

### M6 — Drawing tools & styling

**Covers:** FR-04, DR-08 · **Depends on:** M5 · **Phase:** P2

**Purpose.** All tools the SRS lists — freehand, basic shapes, text, colour selection, eraser — plus the select/move tool required to manipulate objects.

**Tool catalogue**

| Tool | Key | Behaviour |
|---|:-:|---|
| **Select** | `V` | Click selects topmost element under pointer; drag moves; handles resize (shapes, notes, text width); `Delete`/`Backspace` removes; arrows nudge (1 unit / Shift 10); `Esc` clears selection. Strokes: move + delete only (no resize in v1). |
| **Pen** | `P` | Freehand stroke with current colour/width/opacity. |
| **Rectangle** | `R` | Drag to size; Shift = square. |
| **Ellipse** | `O` | Drag to size; Shift = circle. |
| **Line** | `L` | Drag; Shift = snap to 15° increments. |
| **Arrow** | `A` | Line with arrowhead at end. |
| **Text** | `T` | Click to place → overlay `<textarea>` appears; blur/`Esc`/Ctrl+Enter commits; empty text discards. Double-click existing text to edit. |
| **Sticky note** | `N` | See M7. |
| **Eraser** | `E` | Pointer-down + drag; every element touched by the eraser ring is deleted (D-09). |
| **Hand (pan)** | `H` / hold `Space` | Pan only. |

**Style panel**

* Stroke colour (12 swatches + custom hex), stroke width (S 2 / M 4 / L 8 / XL 14 + slider 1–24), fill (none or colour) for rect/ellipse, opacity (Could), font size (text: 14/18/24/32/48).
* **Selection-aware:** with a selection, edits apply to the selected elements (as an `update` op); with no selection they set the defaults for new elements.

**Functional rules**

* M6-01 **Pen:** collect points from coalesced events; drop points closer than **1.5 screen px** to the last point; on commit apply Ramer–Douglas–Peucker with tolerance ≈ 0.6 px (in world units at current zoom), round to 1 decimal, cap at `MAX_POINTS_PER_STROKE` (reject/auto-split if exceeded). Single click/dot creates a dot (zero-length stroke with round cap).
* M6-02 **Ids/z:** on gesture start generate `id = nanoid()`; `z = maxZ + 1` at commit time.
* M6-03 **Commit model:** a tool produces an **element draft** during the gesture (rendered on the overlay), and emits exactly **one `commit` event** at the end → `{type:'create', element}` to the sync layer (M8), which also stores it in the local element store immediately (optimistic).
* M6-04 **Selection & move:** during drag, local element transforms immediately; throttled **previews** (`element:preview`, 50 ms) are emitted; on pointer-up one `update` op `{x,y}` (or `{x,y,w,h}`) is committed.
* M6-05 **Resize handles** on shapes/notes/text; min size 10×10 world units; handles sized in screen space (not world) for touch (≥ 24 px hit area).
* M6-06 **Eraser:** hit-test along the pointer path (segment sweep, not just points, so fast drags don't skip). Elements under the ring are highlighted (dimmed) during the drag, deleted on pointer-up as **one batched `delete` op set**.
* M6-07 **Text tool:** textarea matches font size × zoom, auto-grows, supports multi-line and IME composition; commit on blur; creates/updates a `text` element; max 1 000 chars (counter shown near limit).
* M6-08 **Cursor feedback:** CSS cursor per tool (crosshair, grab, text, custom eraser ring sized to tool); tool buttons show active state; transient status hints (e.g., "Click and drag to draw a rectangle").
* M6-09 **Read-only mode** (viewer or disconnected-rejected): tool buttons except Hand are disabled with tooltip "View-only access"; pointer events on the canvas only pan; keyboard shortcuts for edit tools ignored. (UI half of **AC-06**; server enforces the other half.)
* M6-10 Tool state lives in `canvasStore` (`activeTool`, `style`, `selection`); tools implemented as small classes with `onPointerDown/Move/Up/Cancel/KeyDown` so new tools plug in without engine changes.
* M6-11 **Keyboard:** shortcuts in Appendix A; they are disabled while a text input/textarea has focus.
* M6-12 *(Could)* Multi-select via Shift+click and marquee; group move/delete/restyle as one batch.

**Tasks**

- [x] F6.1 Tool interface + tool manager (activation, cursor, shortcuts)
- [x] F6.2 Pen tool (+ decimation, RDP util with tests)
- [x] F6.3 Shape tools (rect, ellipse, line, arrow) with Shift constraints
- [x] F6.4 Text tool with overlay editor
- [x] F6.5 Select tool (hit, move, resize, delete, nudge) + selection overlay
- [x] F6.6 Eraser tool (swept hit test, batch delete)
- [x] F6.7 Style panel (colour picker, width, fill, font size; selection-aware)
- [x] F6.8 Toolbar UI (accessible names + shortcut hints), read-only state — *text labels for now; icons arrive with M17*
- [x] S6.1 Zod element schemas in `shared/` (shared with server validation)

**Edge cases.** Zero-size shapes (discard if < 3 units) · text with only whitespace · pointer-up outside canvas · switching tools mid-gesture (commit or cancel deterministically: cancel) · eraser over overlapping elements (all deleted) · select with overlapping elements (topmost by z; Alt-click cycles — Could) · style change with mixed selection types (apply only applicable fields).

**Acceptance criteria (AC-08).** Each of pen, rectangle, ellipse, line, arrow, text, eraser, colour change works and is visible; selection move/resize/delete works; eraser removes only touched elements; in view-only mode none of these modify the board.

**Implementation status — ✅ built and verified (2026-10-05), with the caveats below.**
* **Shared** (`shared/src/schemas/element.js`): Zod schemas for the element types `stroke` / `shape` / `text` / `note` (PRD §8.7) and the three operations `create` / `update` / `delete` (PRD §11), with the limits as constants (stroke width 1–24, font size 8–96, note size 120–600, positions ±50 000). The server will reuse them in M8/M10.
* **One door for every change:** `ElementStore.apply(ops)` (`client/src/features/canvas/ElementStore.js`) validates each op with the shared schemas, re-validates the *merged* element on updates, rejects unknown ids / duplicate ids / no-op updates / a full board, and notifies listeners once per batch. Tools never touch the canvas directly. M8 wraps it for live sync, M11 uses the same ops for undo.
* **Tools** (`features/canvas/tools/`): small classes (`Tool.js` base → `PenTool`, `ShapeTool` for rect/ellipse/line/arrow, `TextTool`, `SelectTool`, `EraserTool`), glued to the engine, store and zustand UI store (`store/canvasUi.js`) by `ToolController`. Pure maths is separate and unit-tested: `simplify.js` (Ramer–Douglas–Peucker, iterative, with a work cap), `shapeDraft.js`, `resize.js`, `styleMapping.js`. The Hand tool is the engine's pan mode.
* **UI:** `Toolbar.jsx` (keys V P R O L A T E H; disabled with "View-only access" for viewers), `StylePanel.jsx` (colour swatches + picker + hex, width presets + slider, opacity, fill, font size; edits the selection when there is one, otherwise the style of new elements), `TextEditor.jsx` (floating textarea scaled by zoom, IME-safe, commits on blur / Esc / Ctrl+Enter), `BoardCanvas.jsx` (puts it all on the board page).
* **Decisions beyond the spec:** (1) there is **no sticky-note tool yet** — notes are M7 (the schema, renderer, resize and style mapping for them already exist); (2) a stroke's raw input is capped at 20 000 points and RDP stops refining after 2 M distance checks, so a freak scribble degrades to a coarser stroke instead of freezing the page; (3) the eraser radius is 10 screen px; (4) the whole style panel is plain controls — layout and look come with M13/M17; (5) a tool switch mid-gesture cancels the gesture.
* **Verified:** `npm run check` passes (client 270, server 270, shared 73 tests, none skipped) and `npm run build` succeeds. In the browser against the real database (throwaway account, cleaned up afterwards): pen, rectangle, ellipse, line and arrow draw; Select picks, moves, resizes by a handle, nudges with the arrow keys and removes with Delete; changing colour and fill with a shape selected restyles that shape; the Text tool opens the editor, Ctrl+Enter commits and the text renders; the Eraser removes only the stroke it crosses. Pen input cost 0.017 ms per move event and a 2 000-point commit took 1.1 ms, far inside a 16 ms frame.
* **Not verified / left for later:** (a) the **≥ 55 fps while drawing** figure was **not measured as frames**: the Browser pane was hidden and throttles `requestAnimationFrame`, so only the per-event and commit cost above was measured — repeat in a visible window; (b) the **viewer (read-only)** path is covered by unit tests but was not clicked through in a browser (it needs a second account — verify together with M8); (c) real touch / Safari; (d) nothing is saved or shared yet — a reload clears the board (M8 shares, M10 saves); (e) the canvas **moves down/up** when the style panel gains or loses rows (for example Rectangle shows an extra Fill row) — a plain-layout side effect for M13/M17 to remove with a fixed-size panel.

---

### M7 — Sticky notes

**Covers:** FR-06 · **Depends on:** M6 (tool framework), M5 · **Phase:** P2 (local), verified live in P3

**Purpose.** Add, move, edit and colour-code sticky notes anywhere on the canvas.

**Functional rules**

* M7-01 **Add:** `N` tool (or toolbar button): click places a 200×200 note centred at the pointer (or viewport centre when invoked from keyboard/button) in the currently selected note colour and immediately enters **edit mode**.
* M7-02 **Edit:** double-click (or Enter on selected) opens the overlay textarea positioned/scaled over the note; commit on blur / Ctrl+Enter / `Esc`(commits; cancel is not offered to avoid data loss); max 1 000 chars with remaining-count hint near the limit; empty new note is kept (blank notes are legitimate) but an *accidentally created and left empty* note is auto-removed if the user presses `Esc` without typing within the same gesture.
* M7-03 **Move:** drag anywhere on the note body with Select (or directly when using the Note tool's grab area); live preview to others during drag (M8 previews) and a committed `update {x,y}` on drop (**AC-03** relies on this).
* M7-04 **Resize:** corner handle, min 120×120, max 600×600.
* M7-05 **Colour-code:** 7-colour palette (§8.7) in the style panel and a quick colour dots popover on the selected note; change = `update {color}`.
* M7-06 **Z-order:** notes participate in normal `(z,id)` ordering; moving or editing a note does **not** auto-raise (avoids surprise reorder); "Bring to front" is Could.
* M7-07 **Text rendering:** word-wrap to note width minus padding (12), line height 1.3, overflow clipped with a small "…" indicator; the full text is visible in edit mode; the outline panel (M13) exposes full text for accessibility.
* M7-08 **Collision handling:** concurrent edit of the same note → whole-text LWW (D-11). A subtle coloured outline + "Alex is editing…" label appears on a note while another user has its editor open (advisory, via `element:preview` of kind `editing`; Could-tier but cheap).
* M7-09 **Viewer behaviour:** notes render and are selectable-for-reading (outline panel) but not draggable or editable.

**Tasks**

- [x] F7.1 Note tool + creation defaults
- [x] F7.2 Note renderer polish (shadow, wrap, clip) — *already built in M5; unchanged*
- [x] F7.3 Edit overlay (reuse text editor component) with commit rules
- [x] F7.4 Drag/resize via Select tool specialisations — *the M6 Select tool already handled notes; M7 adds Enter / double-click to edit*
- [x] F7.5 Colour popover + palette in style panel
- [x] B7.1 Validation for `note` data (size / length / colour whitelist) — *done in the shared schema, which the server reuses in M8*

**Edge cases.** Rapid edit then immediate move by another user (field-level merge keeps both: text + position) · note dragged far outside content bounds (world clamp ±50 000) · note edit while zoomed ≪ 100 % (editor scales; min font display size enforced) · deletion by another user while editing (editor closes with toast "This note was deleted"; text kept in clipboard-style undo? — no; show notice only).

**Acceptance criteria**

* **AC-03:** Given User A adds a note and moves it, when the move completes, then the note appears at its new position for User B (no refresh).
* Editing text and changing colour persist after reload (with M10).
* A viewer can read but cannot move/edit a note (server rejects attempt; position unchanged).


**Implementation status — ✅ built and verified (2026-10-05), with the caveats below.**
* **Shared** (`shared/src/schemas/element.js`): `NOTE_COLORS` (the seven colours of §13.5), `NOTE_DEFAULT_SIZE` (200), `NOTE_DEFAULT_FONT_SIZE` (18); a note's `color` is now an **exact whitelist** (`noteColorSchema`), so neither the app nor, later, the server can store any other colour. Shared tests: 75.
* **Note tool** (`tools/NoteTool.js`, key **N**): a click opens the editor on a 200 × 200 note centred on the pointer; clicking an existing note edits it; **Enter** places one in the middle of the screen (for keyboard users). The note is **stored only when the editor closes** (one `create` op with its text), so a note you back out of leaves nothing behind — not even in the future undo history.
* **Commit rules** (`commitNoteEdit`): blur / Ctrl+Enter keep the note even if empty (blank placeholders are legitimate); **Esc with nothing typed creates nothing**; Esc with text saves it (cancel is not offered, as specified); editing an existing note changes only `text`, and emptying it does **not** delete it (unlike free text); more than 1 000 characters are cut. If the note is deleted while its editor is open, the editor closes without saving.
* **One editor for text and notes** (`TextEditor.jsx` + `tools/editing.js`): for a note it draws the whole note (colour, padding, shadow, size × zoom), so what you type looks exactly like the result; longer text scrolls inside it; the font never goes below 10 px when zoomed far out. **Select tool:** double-click, or Enter on a selected note or text, opens the editor; moving a note changes only `x`, `y` and never raises it (M7-06); resizing 120–600 was already in M6.
* **Colour:** the style panel shows **Note colour** (the seven swatches, no free picker) for the Note tool and for a selected note, plus **Text size** only for an existing note (new notes always start at 18). `NoteColorDots.jsx` floats seven dots above the selected note (the "quick colour popover"). Ink-colour changes skip notes and note-colour changes skip everything else (`styleMapping.js`).
* **Click-away rule:** pressing the board while a text box is open should only close it. The box closes a moment before the tools hear the press, so the Text and Note tools ignore a press that arrives within 150 ms of the box closing (`editorJustClosed`). This also fixes the M6 Text tool, where clicking away opened a second box.
* **Verified:** `npm run check` passes (client 298, server 270, shared 75 tests) and the build succeeds. In the browser against the real database (throwaway account, cleaned up afterwards): the Note tool places notes; typing shows in a mint note; Ctrl+Enter, Esc and click-away all save; Esc with nothing typed creates none; a blank note is kept; the panel's Note colour sets the next note's colour; Select and the colour dots recolour a note; dragging moves it; Enter and double-click reopen the editor; clicking away with the Note tool closes the editor without dropping another note; at about 50 % zoom the editor box shrinks to match (102 px for a 200-unit note) and keeps a 10 px font.
* **Not verified / left for later:** (a) **M7-08** ("Alex is editing…" outline) and the **"This note was deleted" toast** need other participants (M8/M9) — today the editor just closes silently; (b) **M7-09** viewer behaviour and **AC-03** (a second user sees the move) need roles live over sockets (M8) — the viewer rules are unit-tested only; (c) notes are not saved yet — a reload clears the board until M10; (d) dragging from the Note tool itself ("grab area") is not built — use the Select tool; (e) real touch / on-screen-keyboard behaviour of the editor.

---

### M8 — Real-time collaboration core

**Covers:** FR-05, NFR-01, NFR-02, DR-09; server half of FR-03 · **Depends on:** M3, M7 (element schemas), M10 (persistence interface) · **Phase:** P3

**Purpose.** Move ops, previews and presence between participants reliably, quickly, and safely. Design details live in §11 (protocol) and §12 (sync).

**Functional rules — server**

* M8-01 **Handshake auth** (M1-10). On `connection`, attach `socket.data = {userId, displayName}`.
* M8-02 **`board:join {boardId}`:** verify membership (DB, not trusting client); enforce `BOARD_FULL` (live cap 50); `socket.join('board:<id>')` and register in `roomRegistry` **before** reading the board (anything others change meanwhile must reach the joiner; the browser holds it back until the board has arrived — see M10); wait for that board's in-flight saves; load the snapshot (elements in drawing order); ack `{role, you, elements, presence, serverTime}` (plus `snapshot` for a big board, M10-03); broadcast `presence:join`; set `lastOpenedAt`. A socket may be in **one board at a time** (joining another leaves the first).
* M8-03 **`ops:submit {boardId, batchId, ops[]}`:** per batch — rate-limit (token bucket), check size (`≤ 100 ops`, payload ≤ 1 MiB), check **role ≥ editor** (else reject all with `FORBIDDEN` and emit nothing to others), validate each op with Zod (types, ranges, string lengths, colour whitelist/regex, finite numbers, world bounds, per-stroke point cap), enforce element cap, apply to persistence (M10), **broadcast `ops:applied`** to the room excluding the sender, and **ack** the sender `ops:ack {batchId, results[]}` with per-op `{opId, status:'ok'|'rejected', rev?, reason?}`.
* M8-04 **Op semantics (idempotent):**
  * `create {id, type, data, z}` — if `id` absent: insert `rev=1`. If present and `createdBy` = sender and data equal → treat as success (retry). Otherwise reject `CONFLICT`.
  * `update {id, patch}` — shallow-merge `patch` into `data` (field-level LWW), `rev++`; missing id → reject `NOT_FOUND`; patch may also carry `z`.
  * `delete {id}` — remove; missing id → success (idempotent).
* M8-05 **Previews (volatile, not persisted, not acked):** `stroke:progress`, `element:preview`, `cursor:move`. Server checks membership + (for stroke/element previews) role ≥ editor, validates shape/size cheaply, then `socket.to(room).volatile.emit(...)`. Dropped silently under backpressure.
* M8-06 **Ordering:** per-socket order is preserved by the transport; the server applies a socket's batches **sequentially** (await persist before next) so a client's own `create`→`update` can never reorder. Cross-user order = server arrival order.
* M8-07 **Disconnect handling:** remove from room registry, broadcast `presence:leave`, drop that socket's ghost strokes on peers. Persisted ops are unaffected (NFR-04).
* M8-08 **Role & membership changes** from REST (M3-08) call `roomRegistry.updateRole(boardId, userId, role)` / `eject(boardId, userId)`, emitting `member:role-changed` / `member:removed`; board deletion emits `board:deleted` and clears the room.
* M8-09 **Abuse control:** per-socket token bucket (§8.8); repeated violations (> 5 in 10 s) → `error{code:'RATE_LIMITED'}` then disconnect. Unknown events ignored. Any thrown handler error is caught, logged, and returned as an `error` ack — never crashes the process.
* M8-10 **Heartbeat:** Socket.IO ping interval 20 s / timeout 25 s (tunable) so dead peers vanish promptly from presence.

**Functional rules — client**

* M8-11 **Single `RealtimeClient`** wrapping `socket.io-client`: connect with token, auto-reconnect (backoff §8.8), `joinBoard`, `submitOps`, event subscription → store updates. UI components never call the socket directly.
* M8-12 **Op queue:** every local commit is (1) applied locally at once, (2) pushed to `pending` with `opId`, (3) batched on a **50 ms** window (and flushed immediately on `pointerup` of a gesture), (4) sent as one `ops:submit`, (5) removed from `pending` when `ops:ack` arrives. Rejected ops → rollback of that element to server truth (request fresh snapshot or apply returned correction) + toast with reason.
* M8-13 **Throttling rules (client):**
  * `stroke:progress`: points appended since last flush, every **50 ms** (≈ 20 msg/s) while drawing.
  * `element:preview` (drag/resize): latest state only, every **50 ms** (coalesce).
  * `cursor:move`: every **40 ms**, only if the pointer actually moved; world coordinates.
  * Commit batches: **50 ms** window; multiple commits in the window merge into one message.
* M8-14 **Applying remote ops:** `ops:applied` → upsert/delete in the element store and engine; ignore if incoming `rev` ≤ local known `rev` for that id (snapshot dedupe). Remote ghost stroke is replaced by the committed element of the same `id`. Updates targeting an element currently being **actively dragged/edited locally** are stored but not rendered until the local gesture ends (avoids jitter), then reconciled by server order.
* M8-15 **Connection UX:** header chip: *Connected* (green) / *Reconnecting…* (amber, with spinner) / *Offline* (red). While not connected, local editing continues and queues ops (cap 5 000); banner "You're offline — changes will sync when you reconnect". On reconnect → rejoin → apply snapshot → replay `pending` (those the snapshot doesn't already reflect) → clear banner.
* M8-16 **Autosave indicator** (D-17): *Saving…* while `pending` non-empty, *All changes saved* when empty and connected, *Offline – will sync* otherwise.
* M8-17 **Visibility/unload:** on `pagehide`/`beforeunload` attempt a final synchronous flush of `pending`; if ops remain, show the browser's leave-confirmation only when `pending` is non-empty.
* M8-18 **Viewer clients** subscribe to `ops:applied`/presence but their `RealtimeClient` refuses to emit mutation events (and the server would reject anyway).
* M8-19 **Observability:** server logs join/leave, rejected ops (with reason), rate-limit hits, ack latency; dev-only client overlay shows RTT, queue length, msgs/s.

**Tasks**

- [x] B8.1 `sockets/index.js` auth middleware + connection lifecycle + `roomRegistry`
- [x] B8.2 `board:join/leave` handlers (snapshot, presence, caps)
- [x] B8.3 `ops:submit` pipeline (rate limit → authz → Zod → persist → broadcast → ack) — *role check runs first, then the rate limit; peers are told before the write, as M10-01 says*
- [x] B8.4 Preview handlers (volatile relay with validation)
- [x] B8.5 REST→socket bridge for role change / remove / delete
- [x] B8.6 Socket rate limiter + abuse handling
- [x] F8.1 `RealtimeClient` (connect/reconnect/join/submit/subscribe)
- [x] F8.2 Op queue with batching, ack tracking, replay, rollback
- [x] F8.3 Throttlers (progress, preview, cursor) as unit-testable utilities — *one `createThrottle`; the cursor stream itself is M9*
- [x] F8.4 Remote-op application + ghost-stroke manager
- [x] F8.5 Connection chip, offline banner, autosave indicator
- [x] S8.1 Event name constants + Zod payload schemas in `shared/`
- [x] S8.2 Two-client integration test harness (Vitest + `socket.io-client`)

**Edge cases.** Out-of-order delivery of a preview after its commit (ignore previews for ids already committed) · batch with one invalid op (reject only that op, apply the rest) · ack lost on disconnect → replay → `create` idempotency prevents duplicates · server restart mid-session (clients reconnect and resync) · two users delete the same element (second is a no-op success) · update arrives for an element the sender no longer should access (role changed) → `FORBIDDEN` + resync · clock skew (never use client timestamps for ordering) · huge paste/seed of elements (chunk into ≤ 100-op batches, respect rate limit).

**Acceptance criteria**

* **AC-02:** two browsers on the same board; User A draws a stroke → it appears (live during drawing and as the final stroke) on User B with no refresh.
* **AC-06 (server half):** a viewer emitting `ops:submit` (even with a hacked client) receives `FORBIDDEN`, DB and other clients are unchanged.
* Kill the server process during a session → clients show *Reconnecting…*, resume automatically on restart, no duplicate or missing elements.
* With 20 simulated users each drawing, p95 stroke relay latency ≤ 150 ms (§14).

**Implementation status — ✅ built and verified (2026-10-09), with the caveats below.**
* **The server half of M10 was built here**, because M8 cannot work without it: `models/Element.js` (unique `(boardId, id)` and `(boardId, z, id)` indexes), `services/elementService.js` (`loadSnapshot`, `applyOps`) and board-delete cascade. **Still open for M10:** the `verify:board` script (M10-08), an `explain()` check of the indexes (M10-10), the snapshot-chunking decision (M10-03), the optional IndexedDB mirror (M10-11), and the formal M10 task ticks.
* **Shared:** `schemas/socket.js` (join, ops envelope, `stroke:progress`, `element:preview`) and the constants `OFFLINE_QUEUE_CAP`, `GHOST_STROKE_TIMEOUT_MS`, `PREVIEW_TIMEOUT_MS`, `MAX_PROGRESS_NUMBERS`, `PRESENCE_COLORS` (12 colours). `stroke:progress` gained a `cancel` flag so abandoned strokes vanish for others at once.
* **Server:** `sockets/boardHandlers.js` (join/leave, `ops:submit`, previews), `roomRegistry.js` (who is on which board, one entry per person, role kept here), `realtime.js` (the object REST routes call: rename, delete, role change, removal), `utils/tokenBucket.js`. `createRealtime()` is built before the Socket.IO server and attached afterwards, because the HTTP app is created first.
* **How `applyOps` works:** the ops of a batch are checked one by one (a bad op never rejects its neighbours), applied to an in-memory copy so later ops see earlier ones, then written with one ordered `bulkWrite`. Updates `$set` each field separately (`data.x`) and `$inc rev`, so two people changing different fields both win. Peers are told **before** the write; if the write fails twice the sender gets `PERSIST_FAILED` and the room gets `board:resync`. Batches for one board run strictly one after another (an in-process queue), which is what gives every change its place in line — **this assumes one server process** (true for this project; a second process would need a shared lock).
* **Roles:** read fresh from the registry on every batch, so a demotion applies at once; a rejected batch from a viewer also sends that socket `board:resync`. REST role changes and removals reach live sockets through `realtime`.
* **Abuse control:** a token bucket per connection (100 ops/s, burst 300; 60 previews/s); more than 5 violations in 10 s sends `error` and disconnects. Handlers are wrapped so a thrown error is logged and answered, never fatal.
* **Client:** `lib/realtime.js` (`RealtimeClient`: token read fresh at every connect, refresh on `TOKEN_EXPIRED`, backoff with jitter, offline/online events), `features/canvas/sync/` — `BoardSync` (orchestrator), `OpQueue`, `GhostLayer`, `throttle.js`, `SyncStatus.jsx` — and `store/syncStore.js`. `ElementStore` now marks each change `origin: "local" | "remote"` and has `applyRemote()`. The first change goes out immediately and the rest every 50 ms. Pen and Select tools call `context.broadcast` to show strokes and drags live.
* **Reconnect algorithm (§12.4):** on reconnect the board is loaded afresh, waiting changes are filtered against it (`OpQueue.reconcile`), shown again on top and sent. Sending a change twice is safe because the server treats a repeated create as a retry.
* **Verified:** `npm run check` passes — client 376, server 308 (30 new real-server/real-database tests in `realtime.int.test.js`), shared 91. In the real app against Atlas, with the browser as the owner and a Node socket client as a second person (Bob, editor): Bob's live stroke and note appeared in the browser with no refresh; a stroke drawn in the browser reached Bob as 17 progress messages plus the saved stroke (**AC-02**); after a page reload everything was restored (**AC-05**); with the server hard-killed the page showed *Reconnecting… / Offline – will sync* and the offline banner, a stroke drawn meanwhile was saved exactly once after restart and the page returned to *Connected · All changes saved* with no duplicates (**kill-and-restart criterion**); a REST role change reached the live socket, the viewer's next edit was `FORBIDDEN`, and removal ejected the socket (**AC-06 server half**). Throwaway accounts, board and elements were deleted afterwards.
* **Not verified / not built:** (a) **p95 ≤ 150 ms with 20 simulated users** was not measured; (b) a second *browser* as a second user was not used (a Node client played the second person); (c) the **PERSIST_FAILED** path on the server has no automated test (it is covered on the client side only); (d) **M8-14** — holding back remote updates to an element you are dragging yourself — is not built (your own drag value wins at the next move anyway); (e) **M8-17** — leaving the page asks the browser to confirm and tries one last send, but a truly synchronous flush is not possible; (f) **M8-19** dev overlay (RTT, queue length) is not built, the server only logs ack time at debug level; (g) `element:preview` kind `editing` ("Alex is editing…") is accepted by the schema but nothing sends or shows it (M7-08/M9); (h) touch devices and Safari; (i) the offline queue cap (5 000) shows a message but is not tested end to end.
* **For M9:** the registry already assigns each person a colour, answers `presence` in the join reply and emits `presence:join/leave/role`; M9 adds the cursor relay, the avatar list, join/leave toasts and the client presence store.

---

### M9 — Presence & live cursors

**Covers:** FR-07 · **Depends on:** M8 · **Phase:** P4

**Purpose.** Everyone sees who is here and where they are pointing.

**Functional rules**

* M9-01 **Presence list:** on join the server returns the current list `[{userId, displayName, color, role, connections}]`; `presence:join` / `presence:leave` keep it live. Same user with multiple tabs appears **once** (`connections` count); they leave only when the last connection closes.
* M9-02 **Colour assignment:** server assigns each present user a distinct colour from a 12-colour accessible palette (least-used first, stable for the user's stay); returned in presence payloads; used for cursor, avatar ring, and (advisory) element outlines.
* M9-03 **Cursors:** local pointer position (world coords) sent via volatile `cursor:move` (§8.13); receivers render an arrow icon in the user's colour with a **name label** (truncate 16 chars) in the DOM overlay; positions are **interpolated** (lerp over ≈ 60 ms) for smoothness; labels stay readable at any zoom (screen-space size).
* M9-04 **Hide rules:** pointer leaves canvas → `cursor:leave`; idle ≥ 5 s → fade out; users never see their own remote cursor; off-screen participants get an edge indicator (Could).
* M9-05 **Viewers' cursors** are shown too (so a facilitator sees who is following).
* M9-06 **Header avatars:** up to 5 avatar chips (initials in user colour, tooltip = name + role) + "+N" overflow popover listing everyone; role badge in the list; the owner sees quick "Make editor/viewer" actions in the popover (calls M3 APIs).
* M9-07 **Toasts:** subtle "Alex joined" / "Alex left" (aggregated if > 3 in 5 s).
* M9-08 Cursor rendering is DOM/CSS-transform based (no React state per move; update via refs/`requestAnimationFrame`) to avoid re-render storms.
* M9-09 Privacy: only `displayName` and colour are broadcast — never email.

**Tasks**

- [x] B9.1 Presence registry with colour allocator, multi-connection de-dup — *built in M8 (`sockets/roomRegistry.js`)*
- [x] B9.2 `cursor:move` relay (volatile) + `cursor:leave`
- [x] F9.1 `presenceStore` + header avatars/popover
- [x] F9.2 Cursor layer (DOM) with interpolation, idle fade, label
- [x] F9.3 Join/leave toasts

**Edge cases.** 20 cursors moving at once (ensure 60 fps; batch DOM writes) · user with long/emoji name · colour exhaustion beyond 12 users (recycle least-used) · cursor outside visible area · tab hidden (stop sending).

**Acceptance criteria (AC-04).** Given three participants connected, when one moves their pointer across the canvas, then the other two see that participant's coloured cursor and display name moving, within the latency target; cursor disappears after leaving/idle/disconnect.

**Implementation status — ✅ built and verified (2026-10-09), with the caveats below.**
* **Server:** `cursor:move` (any member, viewers included) is checked with `cursorMoveSchema` (finite, within ±50 000), must be for the board the socket has joined, shares the 60 messages/s bucket with the previews, and is relayed with `volatile` as `cursor:update { userId, x, y }` to everyone else. `cursor:leave` is relayed as `{ userId }`. **Nothing but the id and the position is sent** (the name and colour travel once, in the presence list; no e-mail anywhere) — a test checks the exact keys. B9.1 (registry with colour allocation and one entry per person) was already built in M8; M9 adds the cursor relay.
* **Client state:** `store/presenceStore.js` (you, people, toasts) written by `PresenceTracker`, which also makes the toasts: up to three separate "Alex joined / left" messages, and more than three within 5 s become one "N people joined" (4 s lifetime). `CursorState` (no DOM, no timers) keeps each cursor's target and shown position, glides ~95 % of the way in 60 ms with frame-rate-independent smoothing, and hides a cursor idle for 5 s.
* **Client UI:** `CursorLayer.jsx` renders one element per other person and writes their position straight to the element once per animation frame (`translate3d`, only when the value changed; the loop sleeps when nothing moves) — no React state per move (M9-08). Names are cut at 16 characters (counting whole characters, so emoji are not split) and stay screen-sized at any zoom; your own cursor is never drawn. `PresenceBar.jsx`: up to five avatars (initials in the person's colour, tooltip and accessible label = name and role) and a button that opens the full list; the owner gets "Make editor / Make viewer" for everyone except themselves (existing member API; the result comes back live through `presence:role`). `PresenceToasts.jsx` shows the toasts in a polite live region.
* **Sharing your own pointer:** `BoardSync` takes the position from every engine pointer event (hover or pressed — independent of the drawing tools, so viewers share too), rounds it to one decimal, sends it at most every 40 ms and only when it changed, sends `cursor:leave` when the pointer leaves the canvas, and stops (with a `cursor:leave`) while the tab is hidden. It sends nothing before the board is open.
* **Verified:** `npm run check` passes — client 411, server 314 (6 new cursor tests: three people, viewer cursor, leave, exact payload keys, malformed/outsider messages ignored, disconnect), shared 99. In the real app against Atlas, browser as the owner and a Node script playing seven other people (two viewers, a 33-character name, an emoji name): cursors appeared in each person's colour with their names, the long name showed as "Bartholomew Mon…", a viewer's cursor was shown (**AC-04**); the avatar bar showed five avatars and "+3"; the list showed all eight with roles and "Make viewer / Make editor" for the seven others, and changing Bob to viewer updated the list live; after the peers stopped moving every cursor faded out (opacity 0); when the peers disconnected the avatars and cursor elements were removed; seven quick arrivals produced the single toast "7 people joined", and the departures ended with "7 people left"; hovering over the canvas in the browser sent 25 `cursor:update` messages (rounded world coordinates) to a viewer peer, and leaving the canvas sent `cursor:leave`. The throwaway accounts, board and invites were deleted afterwards.
* **Not verified / not built:** (a) **Delivery under heavy fan-in:** cursor updates are volatile by design and are dropped whenever the receiver's connection is busy. With seven peers sending at once, the observer received roughly a third of the updates per sender (about 9 per second each instead of 25; with all seven moving in lock-step it was far worse, which only a test script does); interpolation hides it and the last position always follows, but at 20 people moving at once the fan-out is ~500 messages/s per receiver. If the M14 load test shows a problem, the fix is for the server to merge one board's cursor updates into a single message every 40 ms — that would change §11 and is **not** done. (b) The idle fade could only be confirmed after forcing a render (the browser pane in this environment pauses animation frames while hidden); in a visible tab the loop runs continuously. (c) The viewer's own pointer was tested through the server and `BoardSync` unit tests, not in a second browser. (d) Edge indicators for off-screen participants (Could) are not built. (e) Touch devices (a finger sends no hover, so a touch user's cursor only moves while drawing or panning) and Safari. (f) `element:preview` kind "editing" ("Alex is editing…", M7-08) is still not sent or shown.

---

### M10 — Persistence & recovery

**Covers:** FR-08, NFR-04, DR-11 · **Depends on:** M2 (models), used by M8 · **Phase:** P3 (core), P4 (shutdown/recovery polish)

**Purpose.** Boards survive refreshes, crashes and abrupt disconnects. "Stable saving" outranks extra tools.

**Functional rules**

* M10-01 **Write path:** `elementService.applyOps(boardId, userId, ops)` converts valid ops into one `bulkWrite` (`insertOne`/`updateOne` with `$set` on `data.<field>` + `$inc rev` /`deleteOne`) keyed by `(boardId, id)`. An op batch is acknowledged **only after** the write resolves; peers receive the broadcast **before** the write finishes (low latency) — if the write fails, the sender gets `rejected: PERSIST_FAILED`, and the server emits a corrective `board:resync` to the room.
* M10-02 **Element count/cap:** maintain `boards.elementCount` with `$inc` after successful writes; refuse creates beyond `MAX_ELEMENTS_PER_BOARD` (`BOARD_LIMIT`).
* M10-03 **Read path:** `board:join` snapshot = the board's elements read in **id order** (stable while others edit) and sorted for drawing, projected to wire format. For ≥ 5 000 elements stream in chunks of ≤ 1 000 via ack + `board:snapshot-chunk` events. *(Decided and built in M10 after measuring; see the status block.)*
* M10-04 **`lastActivityAt`** updated at most every 10 s per board per process (in-memory throttle).
* M10-05 **Durability guarantee (NFR-04):** once `ops:ack` is received by a client, the op survives server restart. A participant disconnecting loses at most their *uncommitted gesture* (D-08).
* M10-06 **Graceful shutdown:** on SIGTERM wait for in-flight `applyOps` promises (bounded 10 s), then close sockets (clients auto-reconnect to the replacement).
* M10-07 **Resume:** reopening the board (new tab/browser/device) shows exactly the persisted element set, with identical z-order and styling (**AC-05**).
* M10-08 **Consistency check tool:** dev script `npm run verify:board <id>` compares a socket snapshot with a DB read and prints diffs (used by tests/demo prep).
* M10-09 **Retention/cleanup:** deleting a board cascades (M2-04). No automatic expiry in this release.
* M10-10 **Indexes** per §8; ensure `explain()` shows index use for snapshot and `(boardId,id)` updates.
* M10-11 *(Could)* Client IndexedDB mirror of `pending` to survive tab crash.
* M10-12 *(Could)* Snapshot compaction/cache of hot boards in memory with write-behind (only if load tests show DB as bottleneck).

**Tasks**

- [x] B10.1 `Element` model + indexes + wire⇄doc mapper — *built in M8*
- [x] B10.2 `elementService.applyOps` (bulkWrite, idempotency rules, cap, count maintenance) — *built in M8; retry-safe upserts and count repair added in M10*
- [x] B10.3 Snapshot loader (+ chunking decision) — *chunked streaming built*
- [x] B10.4 Activity throttle, shutdown flush
- [x] B10.5 `verify:board` script
- [x] F10.1 Snapshot application, loading skeleton on board open ("Loading board…", error + retry) — *with progress for big boards*

**Edge cases.** Mongo transient failure → retry once with jitter then reject op (client keeps it in `pending` and retries later) · partial bulkWrite failure (ordered:true semantic; report per-op) · duplicate create retry (idempotent) · simultaneous updates same element (both applied in arrival order; `rev` strictly increases) · extremely large `points` arrays rejected before DB.

**Acceptance criteria**

* **AC-05:** board has saved content; user closes the browser, reopens the board → previous content restored exactly.
* **AC-13:** while User A is mid-session, User B's network is cut; B's previously acknowledged work remains on A's screen and in the DB.
* Server `kill -9` then restart → every previously acked element still present.

**Implementation status — ✅ built and verified (2026-10-09), with the caveats below.** (Most of the server half was built inside M8; this module finished it and fixed what measuring showed.)
* **Two real gaps found and fixed.** (1) **Join race:** M8 loaded a board and only then entered the room, so changes committed during a slow read were lost for the new person. The server now enters the room **first**, waits for the changes being saved for that board right now (`elementService.whenBoardIdle`: a change is announced *before* it is written, so a person joining in that gap would otherwise miss it in both places), then reads. The browser holds back live changes until the board has arrived and then applies the ones the board does not already contain (by revision), followed by its own unsent changes. Both fixes were proved necessary by removing them and watching a test fail. (2) **Database read failure:** a failure while reading the elements a change refers to used to make the client drop the whole batch; it now answers `PERSIST_FAILED` (nothing announced) so the client retries.
* **Saving is now retry-safe:** a create is an upsert (`$setOnInsert`), so the automatic retry, or a client resending after a lost answer, can never duplicate or fail on a duplicate key. After a retry or a final failure the board's element count is **re-counted** (`repairCount`), because some writes may have landed before the error. Tested with: a hiccup then success; both attempts failing (`PERSIST_FAILED`, peers told to resync, same change accepted later); the write landing but the answer lost, twice (stored once, count right); a delete landing but the answer lost; a read failure. Removing the count repair makes two of those tests fail.
* **Snapshots (M10-03, M10-10):** read in **id order** and sorted for drawing in memory — an id never changes, so a long read cannot skip or repeat an element when someone brings another to the front meanwhile (that would move it inside a z-ordered index). Boards with at least 5 000 elements open in **chunks of 1 000**: the `board:join` reply holds the first chunk plus `snapshot: { id, more, total }`, the rest follows as `board:snapshot-chunk { snapshotId, seq, elements, last }` (the last chunk may be empty), one chunk ahead is read so a stale stored count cannot mislead, a new join cancels the previous stream, and a stalled stream is asked for again after 20 s. The cursor fetches one chunk per batch (the driver's default batches are up to 16 MB and made the first chunk arrive late). The browser shows the board as it fills in ("Loading board… 3 000 of about 7 003 items"), does not send your changes until the whole board is here, and shows them again on top afterwards. An `explain()` test checks that the snapshot, lookup and update queries use `(boardId, id)` and the drawing-order read uses `(boardId, z, id)`, with no collection scan and no sort step.
* **Measured (Atlas, this PC's connection; synthetic strokes of 200 points = a worst case):** the server-side query takes about 5 ms; the time is the transfer from Atlas (about 1 MB/s here). Opening 1 000 elements takes about 1 s, 5 000 about 4–6 s and 20 000 about 17–19 s **in total, unchanged by chunking**, but the **first 1 000 elements now appear after about 1.5 s** whatever the size (before: the whole wait). Compression is irrelevant (the browser link is not the bottleneck). **Recommendation for M14:** if total open time matters, keep hot boards in server memory (M10-12, write-through) — not built.
* **Shutdown (M10-06):** `elementService.drain()` runs first (phase 5): new changes are refused (`PERSIST_FAILED`, the sender retries), the ones being saved finish and are **answered**, then the sockets close (phase 10) and the database last (phase 90). Unit-tested; not run with a real SIGTERM because Windows cannot send one cleanly.
* **verify:board (M10-08):** `npm run verify:board -- <boardId> [--url http://localhost:4000]` joins as the board's owner over a real socket (their "last opened" time is restored afterwards), reads the board from the database, and lists every difference (missing, extra, changed type/z/rev/data, duplicates, wrong drawing order) plus whether the board's stored count is right. Exit code 0 = matches, 1 = differences, 2 = could not check. `socket.io-client` is a dev dependency of the server for this tool.
* **Hard kill (M10-05, AC-13):** `recovery.int.test.js` starts the real `src/index.js`, acknowledges changes, kills the process with SIGKILL, checks the database directly, starts a new process, and checks that the same browser connection reconnects by itself, opens the board with exactly the saved state, and can keep working; a second test resends an already-saved change after the restart and gets one element, not two.
* **Verified:** `npm run check` passes — client 425, server 350 (27 persistence + 2 recovery integration tests, 7 diff tests; the realtime tests all still pass), shared 99. In the real app against Atlas: a throwaway owner opened a board of **7 000 elements** (opened in 8 parts, loading text counted up in thousands, then *Connected · All changes saved*) while a second person added 40 notes and moved 8 rectangles; after Fit the whole grid, the 40 notes and the moved rectangles were all there; `verify:board` said **7 040 received = 7 040 stored = 7 040 on the board**, and with the stored count deliberately set wrong it reported it and exited 1 (bad id: exit 2). With the server killed while the board was open and one stroke drawn meanwhile, the page returned to *Connected · All changes saved* after the restart and the stroke was stored **exactly once** (7 040 → 7 041). All throwaway data was deleted afterwards.
* **Not verified / not built:** (a) **M10-11** IndexedDB mirror of unsent changes (Could) — a closed tab with unsent changes still loses them (the browser asks before leaving); (b) **M10-12** in-memory cache of hot boards (Could); (c) a second *process* of the server is not supported (per-board ordering is an in-process queue); (d) a real SIGTERM shutdown on a running server (Windows); (e) the 20 000-element board was measured on the server side only, not drawn in a browser (M14); (f) the client-side "nothing changed for 20 s" re-request is unit-tested, not provoked for real; (g) a person who opens a big board and immediately edits sees their changes only after the whole board has arrived (by design).

---

### M11 — Undo / redo

**Covers:** FR-09 · **Depends on:** M6, M8, M10 · **Phase:** P4

**Purpose.** Let a user safely revert their own actions without touching others' work.

**Functional rules**

* M11-01 **Command stack per user per session** (`historyStore`): `undoStack[]`, `redoStack[]`, depth ≤ 100 (D-13). Cleared on board leave/reload/logout.
* M11-02 **What is recorded:** only the **local user's committed gestures**, each as `{label, do: ops[], undo: ops[]}`:
  * create → undo = `delete id`
  * delete (single or eraser batch) → undo = `create` with the **full element snapshot** (same id, same z)
  * update (move/resize/restyle/edit) → undo = `update` with the **previous values of the same fields**
  * multi-element gesture (eraser sweep, group move) = **one** command
* M11-03 **Not recorded:** remote ops; previews; viewport changes; selection.
* M11-04 **Execution:** undo/redo emits its inverse ops through the **normal op pipeline** (local apply → queue → server), so peers and the DB see them like any other edit. A new user action clears `redoStack`.
* M11-05 **Conflict handling:** if an inverse op fails locally or on the server (`NOT_FOUND` because someone else deleted the element; `CONFLICT` on re-create), skip that op, keep going with the rest, and show a gentle toast ("Some changes couldn't be undone because they were changed by someone else").
* M11-06 **Text/note editing:** one command per edit session (open → commit) not per keystroke; the browser's native textarea undo handles in-editor typing.
* M11-07 **Shortcuts:** `Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z`, `Ctrl+Y`; toolbar Undo/Redo buttons with disabled state when stacks are empty and tooltips naming the next action ("Undo: Move note").
* M11-08 **Viewers:** history disabled.
* M11-09 Multiple tabs of the same user have independent stacks (documented).

**Tasks**

- [x] F11.1 `historyStore` + command builders in the commit path (tool → sync layer emits `{do, undo}`) — *the store computes the inverse; History records one step per `apply()`*
- [x] F11.2 Undo/redo executors with partial-failure tolerance
- [x] F11.3 Toolbar buttons, shortcuts, labels, toasts
- [x] F11.4 Unit tests for each command type, including eraser batch and concurrent deletion

**Edge cases.** Undo a create that another user has since moved (delete anyway — it is the user's own creation; peers' move is lost with it — documented) · undo delete when the board hit the element cap · redo after peers modified the element (re-apply stored `do` ops; fields overwrite, LWW) · undo while offline (ops queued).

**Acceptance criteria (AC-09).** User draws 3 strokes, undoes twice, redoes once → exactly 2 strokes visible for all participants; another participant's strokes are never affected by this user's undo; viewer has no undo.

**Implementation status — ✅ built and verified (2026-10-09), with the caveats below.**
* **How it works:** every local change already goes through `ElementStore.apply()`, so the store now also works out the **inverse** of what it applied (create → delete; delete → create of the **whole** element, same id and z; update → the **previous values of exactly the fields it changed**) and reports it in the change notification, in the order it must run (last change first). `features/canvas/history/History.js` listens and keeps **one step per gesture** — each tool makes one `apply()` per gesture, so a stroke, a move, a resize, an eraser sweep over many items, a colour change on a selection and a text/note edit session are each one step, with no changes to the tools. Steps are `{ label, do, undo }`, at most 100 deep (`UNDO_DEPTH`, the oldest is forgotten). A new action clears redo.
* **Execution (M11-04):** undo applies the step's `undo` ops and redo its `do` ops through the normal pipeline (`store.apply`), so they are queued, sent and saved like any edit, work offline, and appear for everybody. They are marked `track: false` so they do not become steps themselves; `BoardSync` uses the same flag when it shows waiting changes again after a reconnect (otherwise every reconnect would create phantom steps — a test fails without it).
* **Not recorded (M11-03):** other people's changes (`applyRemote`), board loads, previews, zoom, selection. This is why undo can never touch somebody else's work.
* **Conflicts (M11-05):** an inverse op that no longer applies (someone deleted the element, the board is full) is skipped, the rest of the step still runs, and a notice appears ("Some changes couldn't be undone because they were changed by someone else."). A step where nothing could be undone is dropped (nothing to redo). Undoing a create deletes the element even if someone moved it meanwhile (their move goes with it, as the PRD says); undoing a field never touches a field somebody else changed; redo after someone changed the element re-applies your fields (last writer wins).
* **UI (M11-07):** `Undo` and `Redo` buttons in the toolbar, disabled when there is nothing to do or for viewers, with tooltips naming the step ("Undo: Draw stroke (Ctrl+Z)"); shortcuts Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y (the browser's own undo is suppressed; inside the text box the browser's own undo still works, M11-06). Names come from `history/describe.js` ("Draw stroke", "Add note", "Move note", "Resize rectangle", "Edit text", "Change style note", "Delete 3 items", …). `store/historyStore.js` holds the two labels for the buttons.
* **Viewers (M11-08) and tabs (M11-09):** a viewer has no history (buttons disabled, shortcut does nothing); losing the right to edit empties it, regaining it starts afresh. Each browser tab has its own history, and it is dropped on reload/leaving the board.
* **Verified:** `npm run check` passes — client 466 (37 history tests + 4 sync-path tests), server 350, shared 99. Removing the untracked re-apply in `BoardSync`, or reversing the inverse order, each makes a test fail. In the real app (browser as the owner, a Node client as another editor, then a viewer login): the buttons start disabled ("Nothing to undo"); after three strokes "Undo: Draw stroke (Ctrl+Z)"; Ctrl+Z twice and Ctrl+Shift+Z once left **exactly 2 of the owner's strokes**, and the other editor was told exactly create ×3, delete ×2, create ×1; the toolbar buttons worked too; the saved board then held the owner's 2 strokes **and both of the other editor's strokes untouched** (**AC-09**); a viewer saw both buttons disabled ("View-only access") and Ctrl+Z changed nothing. Throwaway data deleted afterwards.
* **Not verified / not built:** (a) undo pressed **in the middle of a drag or stroke** is not blocked (the half-finished gesture is simply not part of history); (b) arrow-key nudges are one step per key press (not merged); (c) a server-side refusal of an undo (for instance `NOT_FOUND`) shows the normal "Someone else deleted something you were changing" notice and reloads the board, not the special undo wording, which is used only when the browser itself can see the problem; (d) `M11-09` is documented, not separately tested; (e) the history is not kept across a page reload (by design); (f) touch devices have the toolbar buttons but no shortcut.

---

### M12 — Export PNG

**Covers:** FR-11 · **Depends on:** M5, M6 · **Phase:** P4 (Could — schedule after Must/Should are green)

**Functional rules**

* M12-01 *Export PNG* button (and `Ctrl/⌘+Shift+E`) available to all roles.
* M12-02 Compute the **bounding box of all elements** (+ 32 px padding); if the board is empty, export a 1200×800 blank with notice toast.
* M12-03 Render with the **same renderer functions** onto an **offscreen canvas** at scale `min(2, maxCanvasSideLimit / size)` (cap longest side at 8 192 px to avoid browser limits); background **dark `#000000` (default, matches the workspace — D-29)** or transparent via a small options popover (white background = Could; needs light-ink remapping).
* M12-04 Download via `canvas.toBlob('image/png')` → object URL → `<a download>`; filename `boardly-<slug-of-board-name>-<YYYYMMDD-HHmm>.png`; revoke the URL afterwards. Progress feedback for large boards ("Preparing image…") and success/failure toast.
* M12-05 Excludes UI overlays (cursors, selection handles, ghost strokes).
* M12-06 Exported fonts match on-screen fonts (ensure web-font loaded before export).

**Tasks:** [x] F12.1 `exportBounds()` + offscreen render · [x] F12.2 Export button/popover/shortcut · [x] F12.3 Large-board safeguards and tests.

**Edge cases.** Huge extents → downscale rather than fail · Safari canvas size limits · tainted canvas (none; no external images) · empty board.

**Acceptance criteria (AC-11).** Given a board with strokes, shapes, text and notes, when exporting, then a PNG downloads whose contents match the board (all elements, correct colours/positions, no cursors).

**Implementation status — ✅ built and verified (2026-10-09), with the caveats below.**
* **How it works** (`features/canvas/export/`): `planExport(bounds)` decides the picture (content box + 32 units of padding, scale 2, an empty board becomes a blank 1200 × 800 at scale 1); `renderExport` draws every element — sorted by z then id — with the **same `drawElement` renderers** onto a hidden canvas set up as "scale, then shift the top-left to the origin", using the engine's own `TextLayout` so text wraps exactly as on screen; `exportBoardPng` waits for `document.fonts.ready` (M12-06), draws, makes a PNG with `toBlob`, and `downloadBlob` clicks a temporary `<a download>` and revokes the object URL 10 s later. Only elements are drawn, so cursors, selection outlines, resize handles and ghost strokes (which other layers paint) can never appear (M12-05).
* **Safeguards (M12-03, edge cases):** a huge board is drawn **smaller instead of failing**: the scale drops until the longest side is ≤ 8 192 px **and** the area is ≤ 16 777 216 px (Safari's limit, the strictest, applied everywhere); the image is never smaller than 1 px; if the browser cannot make the image the person sees "Could not create the image…" and nothing is downloaded; a very large board shows "…made smaller to fit".
* **UI (M12-01, M12-04):** an **Export PNG** button and a **Transparent background** checkbox above the toolbar (the PRD's "small popover", kept inline for now), and **Ctrl/Cmd+Shift+E**; available to **every role**, viewers included (the button is not role-gated and the shortcut is handled before the edit check). Status line: "Preparing image…" → "Saved boardly-<slug>-<YYYYMMDD-HHmm>.png." plus "The board is empty, so the image is blank." when it applies; double-clicks are ignored while an export runs. File names are lower-case, accents removed, symbols collapsed to single dashes, at most 40 characters ("Café & Crème" → `boardly-cafe-creme-…`), "board" when nothing usable is left.
* **Verified:** `npm run check` passes — client 492 (26 new export tests: sizing and both limits, transforms, background fill versus clear, drawing order, file names, the whole flow with failures, fonts-before-drawing, the shortcut for editors and viewers), server 350, shared 99. In the real app (browser as the owner, a second person keeping a live cursor and a half-drawn stroke on screen, and the rectangle selected) I captured the downloaded PNG and read its pixels: **1 700 × 1 034, opaque #000000 background, every element colour present** (rose stroke, violet rectangle fill with teal edge, orange ellipse, lime text, and the mint note as exactly **400 × 400 px** = 200 units at 2×), **none of the selection colour or of the twelve cursor/ghost colours**, content starting exactly **64 px** (32 units × 2) from every edge, file name `boardly-export-test-cafe-creme-20261009-1350.png` (**AC-11**); the shortcut produced the same export with default prevented; with *Transparent background* the corner pixel had alpha 0; an empty board gave an all-black **1200 × 800** image and the notice. Throwaway data deleted afterwards.
* **Not verified / not built:** (a) a board that really exceeds the size limits was tested with the planning maths, not by drawing a multi-thousand-pixel image in a browser; (b) the white-background option (Could, needs light-ink remapping) is not built; (c) the options are an inline checkbox, not a popover; (d) no progress bar for very large boards, only the message (drawing runs on the main thread and may briefly freeze the page); (e) exporting 20 000 elements was not timed (M14); (f) Safari and touch devices were not tried; (g) a download blocked by the browser's own settings cannot be detected.

---

### M13 — UI/UX shell, responsiveness & accessibility

**Covers:** NFR-05, NFR-06, NFR-07 · **Depends on:** all UI modules (runs continuously from P1) · **Phase:** P1 → P5

**Purpose.** A presentation-ready, intuitive product: *operable without prior training; visible feedback for every action; keyboard-reachable and labelled; usable on tablets.*

**Functional rules**

* M13-01 **Design tokens and base components come from M17 / §13.0 — never redefined here.** Dark theme only (D-24). Contrast ≥ **4.5:1** for text and ≥ 3:1 for control boundaries (§13.0.9 item 5).
* M13-02 **Board page layout** (desktop): top bar (board name · connection chip · autosave status · presence avatars · Share · Export · profile); left vertical **toolbar**; floating **style panel** (appears with tool/selection); bottom-right **zoom controls**; right slide-over **Outline panel** (toggle); full-bleed canvas. All panels are glass surfaces per §13.0.11.
* M13-03 **Tablet (≥ 768 px):** toolbar moves to the bottom edge as a horizontally scrollable bar with ≥ 44 px targets; panels become bottom sheets; no hover-only affordances; pinch-zoom, two-finger pan, pen/touch drawing without scroll bounce. **< 768 px:** view-only-optimised experience acceptable (drawing still works but not a target).
* M13-04 **Feedback for every action (NFR-05):** active-tool highlight; cursor changes; toasts for create/join/share/copy/delete/errors; button loading states; inline form validation; skeletons; optimistic updates; empty states; confirmation for destructive actions; autosave + connection indicators. Toasts are `aria-live="polite"` and auto-dismiss (6 s, pausable).
* M13-05 **Onboarding:** first-time board shows a dismissible hint strip ("Press ? for shortcuts · Drag to draw · Share to invite"); `?` opens a **Shortcuts dialog** (Appendix A).
* M13-06 **Keyboard accessibility (NFR-07, D-12):**
  * Entire non-canvas UI reachable by Tab in logical order, visible focus ring, dialogs trap focus and restore it on close, `Esc` closes dialogs/popovers, menus use arrow keys.
  * Toolbar is a `role="toolbar"` with roving tabindex; every icon button has an accessible name and a tooltip showing the shortcut.
  * Canvas element: `role="application"` with `aria-label="Whiteboard canvas"`, focusable; when focused: `N`/`T` create at viewport centre, **Tab/Shift+Tab** cycles selection through elements in z-order, arrows nudge, Enter edits, Delete removes, `+`/`-`/`0` zoom, arrow keys with Space pan.
  * **Outline panel**: a list (`role="list"`) of all elements ("Sticky note: 'Idea' — by Sam", "Rectangle", "Drawing by Alex") navigable by keyboard; selecting an item selects/centres it on canvas; supports edit/delete via keys. This is the screen-reader-friendly mirror of canvas content.
  * `aria-live` region announces remote collaboration events ("Alex joined", "Sam added a sticky note") rate-limited.
  * Respect `prefers-reduced-motion` (no cursor smoothing animation beyond minimal, no confetti-like effects).
  * Documented limitation: freehand drawing requires a pointing device.
* M13-07 **Error pages:** 404, 403 ("You don't have access to this board" + *Join with a code*), generic error boundary with *Reload*; session-expired modal with re-login that preserves the current URL.
* M13-08 **Responsiveness rule:** no horizontal page scroll at any width ≥ 360 px; Dashboard grid reflows 3→2→1 columns.
* M13-09 **Performance hygiene:** code-split pages (canvas bundle loaded on `/board/:id` only), image/icon sprites, no layout thrash from presence updates.
* M13-10 **Browser support** per D-16; feature-detect Pointer Events/ResizeObserver; show an "unsupported browser" notice otherwise.

**Tasks**

- [~] F13.1 Tokens, base components (Dialog, Toast, Skeleton done; Menu, Tooltip, Tabs, Avatar, Badge → M17)
- [x] F13.2 Board layout (desktop) + responsive tablet layout
- [x] F13.3 Toolbar (roving tabindex, labels) + Shortcuts dialog
- [x] F13.4 Outline panel + canvas keyboard model + live region
- [x] F13.5 Error/empty/loading states across pages
- [~] F13.6 Axe pass and keyboard-only walkthrough done; Lighthouse and a separate contrast audit not done
- [ ] F13.7 Cross-browser + tablet device pass (Safari/iPad, Android Chrome) — not done

**Acceptance criteria.** Keyboard-only user can register, create a board, add a note, type text, change its colour, move it by arrows, share, and log out; axe-core reports 0 critical/serious issues on Login, Dashboard, Board; new tester completes "create board → draw → invite → see friend's stroke" in < 3 minutes without help (NFR-05 usability test with 3 people).

**Implementation status — ✅ built and verified (2026-10-09), with the caveats below.** (Look and feel is deliberately plain: the design system is M17, which the user chose to do later.)
* **Shell and layout (M13-02/03/08):** `AppLayout` (skip link, header, toaster, announcer, session-expired dialog); the board page is a grid of top bar · tools · canvas · side panel. Under 1024 px the tools move to a bottom bar and the side panel under the canvas, with 44 px targets (also for `pointer: coarse`). The dashboard grid reflows 3→2→1 columns; no horizontal scroll was seen at 360 px.
* **Feedback (M13-04):** `toastStore` + `Toaster` (polite live region, 6 s), toasts for create / join / rename / delete / leave / export / errors, skeleton while a board loads, connection and save status chips, empty and no-access states (403 page with a *Join with a code* link).
* **Help (M13-05):** dismissible hint strip, `?` Shortcuts dialog generated from one list (`help/shortcuts.js`).
* **Keyboard (M13-06):** toolbar is `role="toolbar"` with roving tabindex; the board is focusable (`role="application"`): Tab/Shift+Tab walk the elements, arrows nudge, Enter edits, Delete removes, `+ - 0` zoom, Space+arrows pan, N/T/R… pick a tool and Enter creates at the view centre. **Keys are only handled when the board itself is the event target** (so Tab on a zoom button or note colour dot works normally), Esc then Tab leaves the board (no keyboard trap). Dialogs trap focus and give it back to the button that opened them.
* **Outline panel:** list of every element with a spoken description (`describeElement`); choosing an item selects it and scrolls the view to it. `RemoteAnnouncer` announces other people's joins/leaves/additions through a rate-limited sr-only live region.
* **Session expiry (M13-07):** only a **401** on refresh means the session is over; a down server or network shows "Cannot reach the server / Try again" (`status: "unavailable"`) and never signs the person out. When a session really ends mid-use, a dialog appears over the untouched page (a board keeps its unsent changes); signing in again closes it and the board reconnects. Error boundary and unsupported-browser notice (`browserSupport.js`) are in.
* **Reduced motion / touch:** `prefers-reduced-motion` stops cursor smoothing and animations.
* **Verified:** `npm run check` green — client 555, server 350, shared 99 (new tests: axe-core audits of Login, Dashboard and Board; keyboard-trap and "keys on inner buttons" tests, mutation-checked; auth availability; sync reconnect). In the real app against Atlas: axe 0 violations on the audited pages, keyboard-only walkthrough (register-free: sign in → create board → add note → type → change colour → arrows → share → sign out), outline panel, shortcuts dialog, 403 page and join link, tablet and 360 px widths, session-expired dialog over a live board and reconnect after re-login.
* **Not verified / not built:** (a) base components Menu, Tabs, Tooltip, Avatar, Badge and a full token set are left to **M17** (F13.1 partly); (b) **no real Safari / iPad / Android pass** — only emulated widths and touch media queries (F13.7); (c) the 3-person usability test and a contrast audit beyond what axe checks were **not** done; (d) the outline has no "by author" because elements do not record an author; (e) N/T "create at centre" is implemented as pick the tool, then Enter; (f) presence toasts and the generic toaster are two separate live regions; (g) typing "?" through the browser pane's key injector did not fire — the handler was verified with a dispatched key event; (h) the focus-the-password fix in the session-expired dialog is covered by lint/tests but was not re-checked by eye after the last edit.

---

### M14 — Security hardening & NFR verification

**Covers:** NFR-03, NFR-01, NFR-02, DR-10 · **Depends on:** M1–M10 · **Phase:** P5 (controls are built-in from P1; this module audits and proves them)

**Purpose.** Prove the SRS security/performance claims with evidence.

**Functional rules** — see §15 for the full control list. Verification tasks:

* M14-01 **Endpoint authorisation audit:** script iterates the route table and asserts every route except `/health`, `/auth/register|login|refresh` returns 401 without a token, and every board route returns 403/404 for non-members and 403 for insufficient role (**AC-12**).
* M14-02 **Socket authorisation tests:** unauthenticated connect, non-member join, viewer mutation, post-removal mutation, post-role-downgrade mutation, oversize payload, malformed ops, rate-limit flood — all rejected, server stays healthy.
* M14-03 **Secrets hygiene:** secret scan (gitleaks, or a manual grep while no git repo exists) clean; `.env*` ignored; production config validated at boot; no secrets in logs or client bundle (grep build output for secret names).
* M14-04 **Dependency audit:** `npm audit --omit=dev` has no high/critical unresolved; lockfile committed.
* M14-05 **Load/latency test:** Artillery (or custom `socket.io-client` bots): 20 users on one board drawing at 20 msg/s + moving cursors for 5 min; and 100 boards × 3 users. Record p50/p95/p99 relay latency, server CPU/memory, Mongo ops/s; fix hotspots until §14 targets are met.
* M14-06 **Big-board test:** seed 5 000 and 20 000 elements; measure join time and FPS; apply chunking/compression decision from M10-03.
* M14-07 **Chaos checks:** kill server mid-session; drop client network; throttle to "Slow 3G" in devtools; verify no loss/duplication.
* M14-08 **Index verification:** `explain()` on the five hottest queries shows index scans.

**Acceptance criteria.** AC-12 and AC-13 pass; test report committed to `docs/TESTING.md` with measured numbers against each NFR in §14.

**Implementation status — ✅ built and measured (2026-10-24), with targets missed (listed below).** Full numbers and method: `docs/TESTING.md`.
* **M14-01/02 (AC-12):** `routeAudit.http.test.js` (13 tests) and `socketAbuse.int.test.js` (17 tests).
* **M14-03/04:** `npm run scan:secrets` (`tools/secretScan.js`); production boot requires `COOKIE_SECURE=true` and an https `CLIENT_ORIGIN`; log hygiene test. **Found and fixed:** invite codes were written to request/error logs, now `/invites/[code]` (`utils/redactUrl.js`). `npm audit`: 0 vulnerabilities after `npm audit fix`.
* **M14-08:** `indexes.int.test.js`, 11 hot queries all use an index (the PRD said five).
* **M14-05 load test (`npm run load`):** found two real problems. (1) `perMessageDeflate` made volatile cursor/preview messages drop, so it is now **off** (M0-06 updated). (2) 20 people drawing on one board built a save queue that never emptied (340 of 657 saves timed out); fixed with **group commit** in `elementService.applyOps` (waiting batches are saved together; each caller still gets its own answer). 20 users for 5 min: live cursor/preview p95 ≈ 17 ms, 0 of 3 038 saves lost.
* **M14-06 (`npm run bigboard`):** 5 000 elements open in 2.7 s (30-point strokes) to 6 s (100-point strokes); 20 000 in about 24 s. The time equals the database read alone (Atlas → laptop ≈ 0.5 MiB/s).
* **M14-07:** in a real browser with `scripts/flaky-proxy.js`: network drop, slow 3G and a killed server all ended with nothing lost or duplicated (`verify:board`).
* **Not met / not verified:** (a) saved-change relay p95 is 324 ms (A) and about 1 s (100 boards) against the 150 ms target, caused by Atlas shared-tier write latency plus per-board serial saving; (b) join of a 5 000 element board with 100-point strokes is over the 3 s target on this laptop (database-transfer bound); (c) 100 boards × 3 users is at the edge of one Node process under worst-case cursor activity (78-99 % of a core); (d) FPS with 5 000 elements not measured (browser pane throttles frames); (e) secret names in the client bundle not grepped; (f) all numbers come from one laptop with bots on the same machine, not a hosted environment; (g) the raw before/after output of the deflate comparison was not kept.

---

### M15 — Testing & QA

**Covers:** all AC · **Depends on:** continuous · **Phase:** all, formal pass P5

**Rules**

* M15-01 **Unit tests** (Vitest/Jest): geometry & hit-test, RDP/decimation, viewport math, throttlers, op queue (batching/ack/replay/rollback), history commands, Zod schemas, role matrix, invite validity, code generator, password policy.
* M15-02 **API integration tests** (Supertest + a separate Atlas test database `boardly_test`, never the dev DB): auth flows, board CRUD, invites, members, authorisation matrix.
* M15-03 **Socket integration tests:** two or three `socket.io-client` instances: join, ops sync, previews, presence, role enforcement, reconnect/resync, idempotent retry.
* M15-04 **E2E tests** (Playwright with **two browser contexts**): scripted AC-01…AC-06 and AC-07…AC-14 (§16.3), run headless locally (`npm run test:e2e`).
* M15-05 **Manual test plan** (`docs/TESTING.md`): tablet pass, Safari/Firefox pass, keyboard-only pass, flaky-network pass.
* M15-06 **Coverage gates:** ≥ 70 % server services/middleware; ≥ 70 % client lib/engine (non-UI) — pragmatic, not dogmatic.
* M15-07 **Definition of Done (global, §17.5)** enforced in PR template.

**Acceptance criteria.** One local command runs the unit + API + socket + E2E suites and all are green; manual checklist completed and signed in the status note. (CI is added only when C-2 is lifted.)

**Implementation status — ✅ built and verified (2026-10-24), manual pass not done.** Details and the AC → test table: `docs/TESTING.md`.
* **M15-01…03:** the unit, API and socket suites already existed from earlier modules. Audited against the lists above; the gaps were the **throttle** (`createThrottle`, 7 tests), the **invite code generator** (5 tests) and **`hideInviteCode`** (3 tests), now covered. Also fixed the Mongoose `new: true` deprecation warning.
* **M15-04 (`npm run test:e2e`):** Playwright with the installed Chrome, 15 tests = AC-01 … AC-15, each in 2-3 browser windows. The config starts its own server (port 4300) and client (port 5190) against the Atlas **test** database (refuses a name without "test"), so the development servers are never touched. Throwaway users (`e2e-…@example.test`) and their data are removed before and after the run; a restarted server (AC-14) is killed by the teardown. To let one machine sign in many users, the server got an env setting `RATE_LIMIT_MULTIPLIER` (default 1, **refused in production**, tested). Mutation-checked: with the role check removed AC-06 fails, with the relay removed AC-02 fails.
* **M15-06:** `npm run test:coverage` with a 70 % gate. Server services + middleware: 98 % lines / 87.5 % branches; client non-UI code (`.js`): 88.7 % lines / 84.5 % branches.
* **M15-07:** `docs/DEFINITION_OF_DONE.md` (a checklist to copy into a module's notes; there is no PR template without Git hosting).
* **One command:** `npm run test:all` = `npm run check` + `npm run test:e2e`. `npm audit` fix: two new advisories (body-parser, zod) were fixed with `npm audit fix` when the new dev tools were installed.
* **Not verified / not done:** (a) the **manual test plan is written but not performed** (tablet, Safari/Firefox, real phone network, 3-person usability test), so the "signed in the status note" part of the acceptance criteria is open; (b) E2E runs in **Chrome only**; (c) AC-11 checks a valid PNG of sensible size, not its pixels; (d) AC-04 does not compare cursor colours; (e) the client `.jsx` components are in no coverage number (axe and E2E tests cover them); (f) a few small client files have 0 % unit coverage (`boardExport.js`, `useBoardList.js`, two hooks, three tiny stores, `clipboard.js`); they run in the E2E tests but are not measured there; (g) a first run of `playwright` printed the Atlas connection string once in this session's tool output (a config bug, fixed; the string is not stored in any file).

---

### M16 — Documentation & demo

**Covers:** SRS §8 deliverables, NFR-08, mid-point submission · **Depends on:** continuous · **Phase:** P0 skeleton → P5 final

**Deliverable docs (all in `docs/`, linked from README)**

| Doc | Content |
|---|---|
| `ARCHITECTURE.md` | §7 diagrams, module map, request/real-time flows, tech choices, scaling notes |
| `DATA_MODELS.md` | §8 schemas, indexes, constraints, ER diagram |
| `REALTIME_EVENTS.md` | §11 full event catalogue with payload schemas, ack semantics, error codes, ordering and throttling rules |
| `API.md` | §10 endpoints with request/response examples (OpenAPI/Swagger optional) |
| `SETUP.md` | prerequisites (Node.js + an Atlas cluster, no Docker), Atlas steps (cluster, DB user, IP allow-list, connection string), install, env vars, run, seed script, troubleshooting |
| `TESTING.md` | strategy, how to run each suite, load-test method and results, manual checklist |
| `DEMO_SCRIPT.md` | step-by-step 3–5 min mid-point script and final multi-user script (below) |
| `CONTRIBUTING.md` | *(deferred with C-2)* branching, commits, PRs, DoD, code style |

**Mid-point deliverables (≈ 60 %)**

1. **Repo link** — public or access granted; full history (no squashing the main branch's history; no rewriting).
2. **Demo video 3–5 min**, screen recording (not slides). Suggested shot list:
   1. (0:00) Register two users (two browser windows, side by side) — **FR-01 setup**
   2. (0:30) User A creates a board → owner badge — **FR-01**
   3. (1:00) A opens Share → creates *Editor* link → B opens link → joins — **FR-02**
   4. (1:45) Both draw: pen, shapes, text, colours, eraser — **FR-04**
   5. (2:30) A's strokes appear live on B and vice versa — **FR-05**
   6. (3:15) Reload B → content restored (if persistence ready) — **FR-08**
   7. (3:45) Brief note: what's next
3. **Status note** (≤ 1 page): requirements done / in progress / blocked / scope concerns, linked to the matrix in §19; commit-distribution table by member and module.

**Final demo script (≥ 2 users, live)** — create board → invite (Editor + Viewer links) → three users join (one viewer) → simultaneous drawing → add and drag a sticky note → cursors with names → viewer tries to draw (blocked) → undo/redo → refresh a browser (state restored) → kill network briefly (reconnect) → export PNG.

**Tasks:** [ ] S16.1 README + SETUP early (P0) · [ ] S16.2 Keep docs updated per PR (docs-in-PR rule) · [ ] S16.3 Final doc pass · [ ] S16.4 Record demos · [ ] S16.5 Seed script (`npm run seed` → demo users, a populated board) for repeatable demos.

**Acceptance criteria.** A new developer follows `SETUP.md` verbatim and reaches a running app within 10 minutes; each doc exists, is current with the code, and the event catalogue matches the shared event constants.

**Implementation status — ✅ documents and seed built and checked (2026-10-24); the human parts are open.**
* **Docs written from the code, not from the PRD:** `ARCHITECTURE.md`, `DATA_MODELS.md`, `REALTIME_EVENTS.md`, `API.md` (examples are real responses recorded from the running server), `DEMO_SCRIPT.md`, `STATUS_NOTE.md`; `SETUP.md`, `TESTING.md`, `CODE_GUIDE.md`, `DEFINITION_OF_DONE.md` updated. `CONTRIBUTING.md` stays deferred with C-2.
* **Docs cannot drift:** `server/test/docs.test.js` fails if a socket event, an operation-reject reason, a route, a collection, a field or an index exists in the code but not on its page (mutation-checked: renaming an entry in each page makes it fail). The route lister was moved to `test/routeList.js` and is shared with the route audit.
* **S16.5 seed:** `npm run seed` (`server/src/tools/seedDemo.js`, tested in `seed.int.test.js` and by an end-to-end test) creates `demo.alice|bob|cara@example.test` (owner / editor / viewer, one printed password), the board "Product launch planning" with 19 elements (notes, shapes, text, a stroke) and two never-expiring invites. Safe to run again (resets only those accounts and their board); refuses `NODE_ENV=production`.
* **Cleanup of dead code found while writing the event page:** the unused `ping:rtt` event and `SOCKET_COMPRESSION_THRESHOLD_BYTES` constant were removed.
* **Not done / not verified:** (a) the **demo videos** and the signed-off recording (S16.4) are yours to record; the script is ready; (b) the **"new developer follows SETUP.md in 10 minutes"** criterion has not been tested by an independent person (the steps were checked against the code and the test run only); (c) the mid-point "commit distribution by member" table cannot exist without Git history; (d) `API.md` has no OpenAPI file (optional in the PRD); (e) the demo script was not rehearsed end to end with a second person.

---

### M17 — Design system & landing page (Space design)

**Covers:** C-4, C-5; visual layer of NFR-05 / 06 / 07 · **Depends on:** M0 (client scaffold) · **Phase:** **deferred by the owner (C-6)** — originally P0, right after M0. It is built later, once the design is settled; until then other modules ship functional, minimally styled UI and are restyled in M17 · **Unblocks:** consistent visuals for every UI module (M1, M2–M4, M6–M7, M9, M11–M13)

**Purpose.** Turn `docs/DESIGN.md` into code (tokens, base components, page shell) and ship the public landing page. The landing page is the **visual reference** for the whole product: every later page reuses its grid, glass surfaces, typography, icons and motion rules (§13.0.11). Nothing in this module needs the database or the server.

**Functional rules**

* M17-01 **Tokens:** implement §13.0.2 as CSS custom properties in `client/src/styles/tokens.css`; `base.css` sets reset, `body` background `#000000`, text `#F1F5F9`, body font, `::selection`, focus ring (§13.0.5), subtle scrollbars, `color-scheme: dark`. **No raw hex, px radius, shadow or font name may appear outside `tokens.css` and the content-palette module** (§13.5).
* M17-02 **Fonts:** import `@fontsource/chewy` and `@fontsource/patrick-hand` once (`fonts.js`); `font-display: swap`; fallback stacks chosen to minimise layout shift. Body uses the system font stack.
* M17-03 **Base components** in `client/src/components` (each documented with variants, states, a11y): `Button` (primary / secondary / link / inverse; sizes; loading; disabled; leading icon), `IconButton`, `Card` (glass / accent / feature / tertiary), `GlassPanel`, `Badge` and `RoleBadge`, `Avatar`, `TextField` (label, helper, error), `Dialog`, `Toast`, `Tooltip`, `Menu`, `Tabs`, `Skeleton`, `Spinner`, `Icon` (Solar wrapper), `Container` (bounded 1200 px), `Section` (61 px padding), `GridCell`/`StrongGrid` (hairline-ruled grid).
* M17-04 **Icons:** a single `Icon` wrapper maps semantic names → `@solar-icons/react` **Linear** icons (24 px default, 20 px dense). No filled/duotone/bold variants, no emoji or other icon sets.
* M17-05 **Dev-only showcase** route `/_design` renders every component in every state (default, hover, focus, active, disabled, loading, error) for visual QA. Stripped from production builds.
* M17-06 **Landing page** at `/` (public). If the visitor is signed in, the primary nav CTA reads *Open boards* and links to `/boards`. Sections, each inside the bounded container with 61 px vertical padding and hairline separators:
  1. **Nav** (sticky, glass, blur 12 px, hairline bottom border): wordmark *Boardly* in Chewy; anchor links *Features · How it works · Roles*; *Log in* (secondary button) and *Get started* (primary button). On narrow screens a menu button opens a full-width glass sheet.
  2. **Hero**: two-column grid (copy | live-board preview) that stacks on tablet/mobile. Copy = `label-md` eyebrow ("Real-time whiteboard"), `display-lg` headline (e.g. "Think together, on one canvas."), body subcopy (≤ 2 lines), CTAs *Get started free* (primary → `/register`) and *See how it works* (secondary → `#how-it-works`). Preview = a glass panel containing a **static HTML/SVG board mock**: black canvas with dot grid, three sticky notes (secondary / tertiary / primary fills, `#050505` text), a hand-drawn SVG squiggle, and two named cursors. Decorative → `aria-hidden`, with a one-sentence text alternative nearby.
  3. **Feature grid** — *this is the "visual feature section" DESIGN.md describes and is the canonical layout reference.* Section header (eyebrow + `display-lg` title + body), then a strong (hairline-ruled) grid of 8 cards: 4×2 desktop, 2×4 tablet, 1×8 mobile. Cards mix the recipes (mostly glass, one accent, one `feature` mint, one tertiary): **Live drawing · Sticky notes · Invite-only rooms · Edit / view-only roles · Live cursors · Autosave · Undo & redo · Export PNG**. Each = Solar Linear icon, `label-md` title, 16 px body.
  4. **How it works** (`#how-it-works`): 3-cell ruled grid — *01 Create a board · 02 Share a link or room code · 03 Draw together* — numerals in Chewy.
  5. **Roles spotlight** (`#roles`): two feature cards side by side — **Editor** (mint) vs **Viewer** (tertiary) — with capability checklists using the Solar check icon.
  6. **CTA band**: `accent` card (primary fill, `#050505` text) with a `display-lg` line ("Start a board in seconds.") and an *inverse* button (`#09090B` fill, `#F1F5F9` text) because a primary button would vanish on a primary fill.
  7. **Footer**: bounded 4-column grid (brand + one-liner · Product links · Account links · small print), hairline top border, "© Boardly".
* M17-07 **Copy** lives in `client/src/sections/content.js` so it can be changed without touching components. Tone per §13.4.
* M17-08 **Responsive:** full layout ≥ 1024 px; two-column grids at 768–1023 px; single column < 768 px; no horizontal scroll ≥ 360 px; touch targets ≥ 44 px.
* M17-09 **Motion:** GSAP ScrollTrigger section reveals only (§13.0.6): opacity 0→1 and translateY 12 px→0, `ease`, 0.4 s, once. Use `gsap.matchMedia()` so `prefers-reduced-motion: reduce` shows everything immediately; kill triggers on unmount; the hidden initial state is applied only when JS is running (no invisible content without JS). Optional ≤ 8 px cursor drift in the hero mock, same reduced-motion rule.
* M17-10 **Meta:** `<title>`, description, Open Graph tags, theme-color `#000000`, favicon (simple board mark in the Solar Linear style).
* M17-11 **Accessibility:** landmarks (`header`, `nav`, `main`, `footer`), skip-to-content link, logical heading order, visible focus rings, icon-only buttons labelled, contrast checked for every colour pair used (§13.0.9), `forced-colors` support (borders map to system colours).
* M17-12 **Performance:** LCP < 2.5 s on a mid-tier laptop; no raster image > 100 kB (prefer SVG/CSS); landing code-split from the app; only two font families.
* M17-13 **Router:** wire `/` → Landing; add placeholder routes `/login`, `/register`, `/boards` that render a styled stub until M1/M4 replace them.
* M17-14 **Pattern hand-off:** document in `docs/DESIGN_PATTERNS.md` (or the `/_design` page) the page patterns in §13.0.11 — auth card, dashboard grid, dialog, panel, toast — so M1/M4/M13 implement them without reinterpreting DESIGN.md.

**Tasks**

- [ ] F17.1 `tokens.css`, `base.css`, `glass.css` (surface recipes, shadows, blur, fallback)
- [ ] F17.2 Fonts import, `Icon` wrapper + semantic icon map
- [ ] F17.3 Base components + `/_design` showcase
- [ ] F17.4 Landing sections: Nav, Hero (+ board mock), FeatureGrid, HowItWorks, Roles, CtaBand, Footer
- [ ] F17.5 GSAP ScrollTrigger reveals with reduced-motion handling
- [ ] F17.6 Responsive, a11y (axe), performance (Lighthouse) pass
- [ ] F17.7 Router wiring + placeholder routes + meta tags

**Edge cases.** JS disabled → all content visible (reveals are progressive enhancement) · `backdrop-filter` unsupported → solid `#18181B` surface · font fails to load → fallback stack without layout jump · Windows high-contrast / `forced-colors` · very wide monitors (content stays bounded) · signed-in user visiting `/` · Safari blur performance (limit blur to nav and hero panel) · browser zoom 200 %.

**Acceptance criteria**

* The landing page matches §M17-06 at 1440, 1024, 768 and 390 px widths, with no horizontal scroll.
* A search for raw colour/radius/shadow/font values outside `tokens.css` and the content-palette module finds nothing.
* Every component in `/_design` shows all states; all interactive elements are keyboard-reachable with a visible focus ring.
* axe reports 0 critical/serious issues; Lighthouse accessibility ≥ 95; reduced-motion mode shows no animation.
* **Owner sign-off against `docs/DESIGN.md` before any other UI module starts** (this is the gate for C-4).

**Implementation status — the landing page only is built (2026-10-28); the rest of M17 is not started.** *By the owner's decision the landing page follows a different reference than `docs/DESIGN.md`/the Space design:* the style of the portfolio site hsmkrt1996.com (cream paper, ink, blue/yellow/pink/peach, tall condensed capitals in the free *Six Caps* font, big circles, wipes between colours, scattered cards). It is an original implementation with Boardly's own words and drawings, not a copy of that site's code, text or images; the footer credits the inspiration. Other pages were not touched.
* **Where:** `client/src/landing/` (loaded only at `/`, ~85 kB gzipped, with its own `landing.css` scoped under `.lp`). Route: `/` → `Landing` (the only change to `routes.jsx`). New dependency: `lucide-react` (icons); GSAP (ScrollTrigger, Draggable, Inertia, DrawSVG, MotionPath) and Lenis (smooth scroll) were already installed. Words and colours live in `content.js`.
* **What it does:** opening screen (0→100 % counter, then a curtain lifts; shown once per browser session) · hero with four big headline lines between thin rules, blue and yellow circles that breathe and follow the pointer, and a **pink card you can pick up and throw** (GSAP Draggable + Inertia; click opens sign-up) · a white strip on the right edge that opens into a numbered index (Esc closes, focus is kept inside and returned) · a **pinned showcase** of four features that take over with a growing circle of their own colour, a soft blob that follows the pointer with a small looping animation inside it (self-drawing strokes with two named pointers, notes dropping and being dragged, a viewer made an editor, a saving ring with orbiting tool icons) and floating bubbles · eight white feature cards that drop in and can be thrown · a band of huge words that speeds up with the scroll · three steps · a pink closing section with a magnetic round button, an index, two throwable cards and a giant wordmark. Signed-in visitors see *Open boards* instead of the sign-up links.
* **Reduced motion:** with the system setting on there is no opening screen, no smooth or pinned scrolling and nothing is hidden; the sections are simply stacked. Touch screens keep plain scrolling (cards are not draggable there).
* **Verified:** `client/test/landing/content.test.js` (9 tests: slides, icons, menu targets, capitals, and WCAG contrast of every colour pair; it caught two highlight colours that were too faint, now fixed) and `e2e/tests/landing.spec.js` (7 tests in real Chrome: opening screen and no console errors, header links and throwing the card, menu open/link/Esc/focus return, signed-in state, **axe: 0 serious/critical** (it caught small crimson-on-pink text, now fixed), reduced motion, phone width with no sideways overflow). Looked at by eye at 1440 and 390 px.
* **Not done (the rest of M17):** tokens/base components/`/_design` showcase (M17-01…05), restyling the other pages (they keep the plain look), `DESIGN_PATTERNS.md`, Lighthouse and performance numbers for the landing page (LCP not measured), a Safari/Firefox/iPad look, the three-person usability test. Not checked: that the animation stays smooth on a low-end tablet. The card text in the hero says "Throw this card away" but a thrown card stays inside the hero by design.

---

## 10. REST API reference

Base: `/api`. JSON in/out. Auth: `Authorization: Bearer <accessToken>` unless noted. All inputs validated by Zod; unknown fields stripped.

### 10.1 Conventions

**Error shape (all non-2xx):**

```json
{ "error": { "code": "FORBIDDEN", "message": "You do not have permission to do that.", "details": [] } }
```

| HTTP | Typical codes |
|---|---|
| 400 | `VALIDATION_ERROR` (details = field errors), `OWNER_CANNOT_LEAVE` |
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS`, `REFRESH_INVALID`, `REFRESH_REUSED` |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND` (also for non-member board access), `INVITE_INVALID` |
| 409 | `EMAIL_TAKEN` |
| 410 | `INVITE_EXPIRED`, `INVITE_REVOKED`, `INVITE_EXHAUSTED` |
| 422 | `BOARD_FULL`, `BOARD_LIMIT` |
| 429 | `RATE_LIMITED` (with `Retry-After`) |
| 500 | `INTERNAL` (no stack traces to client) |

Pagination: `?limit=20&cursor=<opaque>` → `{items, nextCursor|null}`.

### 10.2 Endpoints

| Method & path | Auth / min role | Body → Response | Module |
|---|---|---|---|
| `GET /health` | none | `{status, db, uptime}` | M0 |
| `POST /auth/register` | none | `{email, password, displayName}` → `201 {user, accessToken}` + cookie | M1 |
| `POST /auth/login` | none | `{email, password}` → `{user, accessToken}` + cookie | M1 |
| `POST /auth/refresh` | cookie | → `{accessToken, user}` (rotates cookie) | M1 |
| `POST /auth/logout` | cookie | → `204` | M1 |
| `GET /users/me` | user | → `{user}` | M1 |
| `PATCH /users/me` | user | `{displayName?, currentPassword?, newPassword?}` → `{user}` | M1 |
| `POST /boards` | user | `{name?}` → `201 {board}` (role `owner`) | M2 |
| `GET /boards` | user | query `filter,q,limit,cursor` → `{items,nextCursor}` | M4 |
| `GET /boards/:boardId` | member | → `{board, role}` | M2 |
| `PATCH /boards/:boardId` | owner | `{name}` → `{board}` | M2 |
| `DELETE /boards/:boardId` | owner | → `204` (cascade + live eject) | M2 |
| `POST /boards/:boardId/leave` | editor/viewer | → `204` | M2 |
| `GET /boards/:boardId/members` | member | → `{members:[{userId,displayName,role}]}` | M3 |
| `PATCH /boards/:boardId/members/:userId` | owner | `{role}` → `{member}` | M3 |
| `DELETE /boards/:boardId/members/:userId` | owner | → `204` | M3 |
| `POST /boards/:boardId/invites` | owner | `{role, expiresInDays?, maxUses?}` → `201 {invite}` | M3 |
| `GET /boards/:boardId/invites` | owner | → `{invites:[…]}` | M3 |
| `DELETE /invites/:inviteId` | owner of its board | → `204` (revoke) | M3 |
| `GET /invites/:code` | user | → `{boardName, ownerName, role}` | M3 |
| `POST /invites/:code/join` | user | → `{boardId, role}` | M3 |
| `POST /join` | user | `{code}` → `{boardId, role}` | M3 |
| `GET /boards/:boardId/elements` | member | → `{elements}` (REST fallback/debug; sockets are canonical) | M10 |
| `PUT /boards/:boardId/thumbnail` | editor | *(Could)* | M4 |
| `POST /boards/:boardId/clear` | owner | *(Could)* removes all elements, emits `board:resync` | M2 |

**Example — create invite**

```http
POST /api/boards/66f.../invites
Authorization: Bearer eyJ...
{ "role": "viewer", "expiresInDays": 7, "maxUses": 30 }

201 { "invite": { "id": "...", "code": "K7Q2M9XPA4", "role": "viewer",
      "link": "https://app.example.com/join/K7Q2M9XPA4",
      "expiresAt": "2026-10-09T10:00:00.000Z", "maxUses": 30, "useCount": 0 } }
```

---

## 11. Real-time (Socket.IO) protocol

Namespace: default `/`. Transport: WebSocket (polling fallback allowed). Handshake: `io(URL, { auth: { token: accessToken } })`. **Protocol version** `1` sent in the handshake query (`v=1`); server rejects unknown majors.

Naming convention: `domain:action`. Payloads are JSON validated with the Zod schemas in `shared/src/schemas`.

### 11.1 Client → Server

| Event | Payload | Ack / reply | Notes |
|---|---|---|---|
| `board:join` | `{ boardId }` | ack `{ ok, role, you:{userId,displayName,color}, elements:[Element], snapshot?:{id,more,total}, presence:[Presence], serverTime }` or `{ ok:false, code }` | Leaves any previous board; membership checked server-side. For a board of ≥ 5 000 elements `elements` is only the first chunk and `snapshot.more` is true (M10-03) |
| `board:leave` | `{ boardId }` | ack `{ok}` | |
| `ops:submit` | `{ boardId, batchId, ops:[Op] }` (≤ 100) | `ops:ack` event **and** ack callback with `{batchId, results:[{opId,status,rev?,reason?}]}` | **Editor+ only.** Persisted. |
| `stroke:progress` | `{ boardId, id, style:{color,width,opacity}, pts:[x,y,…], seq, start?, end? }` | none (volatile) | Editor+. Not persisted. ≤ every 50 ms |
| `element:preview` | `{ boardId, id, kind:'patch'\|'editing', patch?:object }` | none (volatile) | Editor+. Drag/resize/edit indicator. |
| `cursor:move` | `{ boardId, x, y }` | none (volatile) | Any member. ≤ every 40 ms |
| `cursor:leave` | `{ boardId }` | none | |
| `ping:rtt` | `{ t }` | ack `{t}` | Dev overlay RTT *(optional)* |

**`Op` shapes**

```jsonc
{ "opId": "o_ab12", "kind": "create", "id": "n_x1", "type": "note", "z": 12, "data": { ... } }
{ "opId": "o_ab13", "kind": "update", "id": "n_x1", "patch": { "x": 340, "y": 220 } }   // may include "z"
{ "opId": "o_ab14", "kind": "delete", "id": "n_x1" }
```

`opId`: client-unique per op (nanoid). `batchId`: client-unique per message.

### 11.2 Server → Client

| Event | Payload | Sent to | Notes |
|---|---|---|---|
| `ops:applied` | `{ boardId, by:userId, ops:[{kind,id,type?,z?,data?,patch?,rev}] }` | all **others** in room | Committed truth; includes `rev` |
| `ops:ack` | `{ batchId, results:[…] }` | sender | |
| `stroke:progress` | `{ id, by, style, pts, seq, start?, end? }` | others, volatile | Remote ghost stroke |
| `element:preview` | `{ id, by, kind, patch? }` | others, volatile | |
| `cursor:update` | `{ userId, x, y }` | others, volatile | |
| `cursor:leave` | `{ userId }` | others | |
| `presence:join` | `{ userId, displayName, color, role }` | others | Not emitted if user already present via another tab |
| `presence:leave` | `{ userId }` | others | Only when last connection closes |
| `presence:role` | `{ userId, role }` | room | Owner changed someone's role |
| `member:role-changed` | `{ boardId, role }` | affected user's sockets | UI mode switch |
| `member:removed` | `{ boardId }` | affected user's sockets | Then server removes from room |
| `board:renamed` | `{ boardId, name }` | room | |
| `board:deleted` | `{ boardId }` | room | Clients eject |
| `board:resync` | `{ boardId }` | room | Client re-requests snapshot (`board:join`) |
| `board:snapshot-chunk` | `{ boardId, snapshotId, seq, elements, last }` | the joining socket only | The rest of a big board, in id order, 1 000 per chunk; `last` marks the final (possibly empty) chunk |
| `error` | `{ code, message, ref? }` | sender | Non-fatal protocol errors |

### 11.3 Op result reasons

`FORBIDDEN` · `VALIDATION` · `NOT_FOUND` · `CONFLICT` · `BOARD_LIMIT` · `RATE_LIMITED` · `PERSIST_FAILED` · `PAYLOAD_TOO_LARGE`.

### 11.4 Delivery guarantees (summary)

| Class | Events | Guarantee |
|---|---|---|
| **Durable** | `ops:submit` → `ops:applied` / `ops:ack` | Acked ⇒ persisted. At-least-once from client (retry safe: idempotent). Ordered per sender. |
| **Ephemeral** | `stroke:progress`, `element:preview`, `cursor:*` | Best-effort, may drop, never stored; superseded by durable commit |
| **Control** | `presence:*`, `member:*`, `board:*` | Reliable emit; clients tolerate duplicates; `board:resync` heals any divergence |

---

## 12. Sync, conflict resolution, throttling design

### 12.1 Why this design

The SRS asks to *"test early for latency and out-of-order update issues"*. We avoid CRDT/OT complexity (non-goal) and rely on three simple, testable properties: **(1)** every element has a client-generated stable id, **(2)** the server serialises changes into an arrival order and stamps a per-element `rev`, **(3)** a full snapshot on (re)join heals any divergence.

### 12.2 Life of a stroke (reference scenario)

1. `pointerdown` → client picks `id`, starts local draft on overlay layer, sends `stroke:progress {start:true}`.
2. Every 50 ms while moving → `stroke:progress {pts: newPoints, seq:n}`; peers append to a **ghost** stroke keyed by `(by,id)`.
3. `pointerup` → decimate/RDP → commit `{kind:'create', type:'stroke', id, z, data}` → store locally (rendered immediately as committed), push to `pending`, flush immediately.
4. Server validates → broadcasts `ops:applied` to others → persists → sends `ops:ack`.
5. Peers replace the ghost with the committed element (same id). Ghosts with no update for 5 s or from a user who left are discarded.
6. Sender removes the op from `pending` on ack.

### 12.3 Conflict policy

| Scenario | Outcome |
|---|---|
| Same element, different fields (A moves, B recolours) | Both apply (field-level merge) |
| Same element, same field (A and B both move) | Later **server arrival** wins; both clients converge on that value |
| A edits note text while B edits same note text | Whole-string last-writer-wins; editing indicator (M7-08) reduces likelihood |
| A updates an element B deleted | Update rejected `NOT_FOUND`; A's client drops the local element |
| Both create at same z | Ties broken by `id` — identical order on all clients |
| Delete vs delete | Idempotent success |
| Local edit arrives while remote update for same element is in flight | Local gesture in progress is not disturbed (M8-14); server order reconciles at gesture end |

### 12.4 Reconnection & resync algorithm

1. Transport drops → state `Reconnecting`; local edits continue, queued in `pending` (cap 5 000).
2. Reconnect with a **fresh access token** (refresh first if expired).
3. `board:join` → snapshot `S` (elements with `rev`).
4. Replace local store with `S`; clear ghosts.
5. For each op in `pending` (original order): `create` → skip if `id ∈ S` with same author & data, else resend; `update` → resend only if `id ∈ S`; `delete` → resend if `id ∈ S`.
6. Flush; on acks clear `pending`; rejected ops roll back with a toast.

### 12.5 z-order

Client proposes `z = maxKnownZ + 1` on creation; ties (concurrent creators) resolve by `id`. Stored `z` is authoritative on snapshot. `maxKnownZ` updates from every applied op/snapshot.

### 12.6 Throttling & batching summary

| Stream | Technique | Rate | Server cost |
|---|---|---|---|
| Stroke in progress | accumulate points, flush on timer | 20 msg/s/drawer | relay only, volatile |
| Drag/resize preview | coalesce to latest | 20 msg/s/mover | relay only, volatile |
| Cursor | throttle + only-if-moved + volatile | 25 msg/s/user | relay only, volatile |
| Commits | 50 ms batching window + immediate flush on gesture end | ≤ 20 msg/s, usually ≪ | validate + bulkWrite |
| Points per stroke | min-distance filter + RDP + 1-decimal rounding | — | payload ≈ 10× smaller |
| Snapshots | no socket compression (M14); chunks of ≤ 1 000 elements for boards ≥ 5 000 | on join | 1 indexed query |

**Bandwidth sanity check:** 20 users all drawing, 20 msg/s × ~0.5 kB × 19 recipients ≈ 190 kB/s per client worst case — acceptable; typical use is far lower since few users draw simultaneously.

---

## 13. UI/UX specification

### 13.0 Design system — Space (authoritative)

> **Source:** `docs/DESIGN.md` ("Space – Visual Ideation Workspace", version *alpha*). It is followed **strictly** (C-4). If this PRD and DESIGN.md disagree on a visual matter, DESIGN.md wins; where DESIGN.md contradicts *itself*, the resolution in §13.0.9 applies. Implementation lives in module **M17**; all other modules consume it.

#### 13.0.1 Character

Dark, glassy, grid-based and bounded. Playful display type (Chewy) over crisp system body text, hand-written uppercase labels (Patrick Hand), linear Solar icons, hairline borders and soft black shadows. Motion is minimal. Cards and buttons are square-cornered; rounded forms appear only on small chrome (badges, avatars, inputs, dialogs).

#### 13.0.2 Tokens (`client/src/styles/tokens.css`)

```css
:root {
  color-scheme: dark;

  /* colour roles (DESIGN.md) */
  --color-primary:        #13A8FF;   /* main accent, actions, active states */
  --color-secondary:      #A8EFCF;   /* supporting accent (mint) */
  --color-tertiary:       #FFC4A6;   /* contrast accent (peach) */
  --color-neutral:        #F1F5F9;
  --color-background:     #000000;
  --color-surface:        #18181B;
  --color-text-primary:   #F1F5F9;
  --color-text-secondary: #050505;   /* ink ON light accent fills */
  --color-text-on-primary:#09090B;   /* text on the primary button */
  --color-border:         #27272A;
  --color-accent:         var(--color-primary);
  --color-danger:         #FF6B6B;   /* semantic exception (D-26) */
  --color-text-muted:     rgb(241 245 249 / 0.65);   /* derived from neutral */
  --color-control-border: rgb(241 245 249 / 0.45);   /* derived from neutral; a11y (§13.0.9) */

  /* typography */
  --font-display: "Chewy", system-ui, sans-serif;           /* display-lg */
  --font-label:   "Patrick Hand", system-ui, sans-serif;    /* label-md / label-sm */
  --font-body:    system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;

  /* spacing (base rhythm 12px) */
  --space-12: 12px;  --space-14: 14px;  --space-14-33: 14.33px;  --space-18: 18px;
  --space-22: 22px;  --space-24: 24px;  --space-28: 28px;        --space-36: 36px;
  --gap-sm: 12px;    --gap-md: 16px;    --gap-lg: 28px;
  --card-padding: 25px;     --card-padding-compact: 12px;     --section-padding: 61px;
  --container-max: 1200px;  /* assumption, Q-17 */

  /* radii */
  --radius-component: 0px;   /* buttons, cards */
  --radius-input: 4px;  --radius-tooltip: 5px;  --radius-menu: 10px;
  --radius-panel: 12px; --radius-pill: 9999px;

  /* depth */
  --border-hairline: 0.67px solid var(--color-border);
  --shadow-1: 0 8px 18px rgb(0 0 0 / 0.4);
  --shadow-2: 0 8px 30px rgb(0 0 0 / 0.4);
  --shadow-3: 0 6px 18px rgb(0 0 0 / 0.5), inset 0 0 0 1px rgb(255 255 255 / 0.1);
  --blur-1: 18px;  --blur-2: 12px;
  --glass-bg: rgb(24 24 27 / 0.6);

  /* motion */
  --ease: ease;  --dur-fast: 150ms;  --dur-reveal: 400ms;
}
```

#### 13.0.3 Typography

| Role | Font | Size / line | Weight | Case / tracking | Used for |
|---|---|---|---|---|---|
| `display-lg` | Chewy | 42 px / 42 px | 400 | normal | Page and section headlines, big numerals |
| `body-md` | System font | 16 px / 24 px (14 px for secondary text) | 400 | normal | All running text and UI copy |
| `label-md` | Patrick Hand | 20 px / 30 px | 700 | **UPPERCASE**, +0.4 px | Buttons, eyebrows, card titles, form-field labels |
| `label-sm` *(derived)* | Patrick Hand | 14 px / 20 px | 700 | UPPERCASE, +0.4 px | Dense app chrome only: badges, panel headings, cursor name pills |

Only the three DESIGN.md styles plus the derived `label-sm` exist. No other families or sizes.

#### 13.0.4 Layout

* **Grid, bounded, strong.** Content sits in a centred container (max 1200 px) with 24 px side gutters (12 px below 480 px). "Strong grid" = cells share visible 0.67 px `#27272A` borders so the grid itself is a visible structure.
* **Rhythm:** base unit 12 px; scale 12 / 14 / 14.33 / 18 / 22 / 24 / 28 / 36; gaps 12 / 16 / 28; section padding 61 px; card padding 25 px (compact cards 12 px).
* **Breakpoints:** ≥ 1024 desktop, 768–1023 tablet, < 768 mobile.
* Preserve the grid and bounded frame before changing ornament.

#### 13.0.5 Surfaces and components

**Glass surface recipe** (cards, nav, panels, dialogs): `background: var(--glass-bg)`; `backdrop-filter: blur(var(--blur-1))` (large panels) or `blur(var(--blur-2))` (small controls); `border: var(--border-hairline)`; shadow by role — cards `--shadow-1`, floating panels/dialogs `--shadow-2`, hero panel/toolbars `--shadow-3`. Fallback without `backdrop-filter`: solid `--color-surface`.

| Component | Spec |
|---|---|
| **Button — primary** | Fill `--color-primary`, text `#09090B`, `label-md`, radius 0, padding 12 × 18, min-height 44, hairline **right** border `--color-border` (as DESIGN.md). Hover `brightness(1.08)`, active `brightness(.95)`, disabled 40 % opacity, loading = Solar spinner replaces icon. Focus ring: 2 px `--color-neutral`, offset 2 px. |
| **Button — secondary** | Transparent, text `--color-neutral`, `label-md`, radius 0, same padding/min-height, hairline right border. Hover: neutral at 6 % fill. |
| **Button — link** | Text `--color-neutral`, no border, underline on hover (offset 4 px), hover colour primary. |
| **Button — inverse** *(only on primary-filled cards)* | Fill `#09090B`, text `--color-neutral`. |
| **Icon button** | 44 × 44, radius 0, Solar Linear 24 px; active state = primary fill + `#09090B` icon. |
| **Card — glass (default)** | Glass surface, radius 0, padding 12 (compact) or 25, no shadow. |
| **Card — accent** | Fill `--color-primary`, text `#050505`, radius 0, padding 12, no shadow. |
| **Card — feature** | Fill `--color-secondary` (mint) or `--color-tertiary` (peach), text `#050505`, radius 0, padding 25, `--shadow-1`. |
| **TextField** | Fill `--color-surface`, text neutral, placeholder `--color-text-muted`, radius 4, hairline border using `--color-control-border`; label above in `label-md`; helper/error text 14 px (error in `--color-danger` + Solar alert icon). Focus: border primary + 2 px primary outline. |
| **Badge / role badge** | Radius 9999, `label-sm`, text `#050505`. **Owner = primary, Editor = secondary, Viewer = tertiary.** |
| **Avatar** | Radius 9999, fill = presence colour, initials `#050505` `label-sm`. |
| **Tooltip** | Fill `--color-surface`, hairline border, radius 5, 14 px body; shows shortcut keys. |
| **Menu / popover** | Glass, radius 10, `--shadow-2`. |
| **Dialog** | Glass, blur 18, radius 12, padding 25, `--shadow-2`; scrim `rgb(0 0 0 / .6)`; focus-trapped. |
| **Toast** | Glass, radius 10, `--shadow-1`, 3 px left bar: info = primary, success = secondary, warning = tertiary, error = danger. |
| **Floating toolbar / panels (board)** | Glass, radius 12, `--shadow-3`. |
| **Skeleton** | `--color-surface` blocks, 1.2 s opacity pulse (static under reduced motion). |
| **Focus ring (global)** | `outline: 2px solid var(--color-primary); outline-offset: 2px` on every interactive element. |

**Iconography:** Solar, **Linear** variant only, via `@solar-icons/react`; 24 px (20 px dense), `currentColor`. Every icon-only control has an accessible name.

#### 13.0.6 Motion

Minimal and interface-led. Easing `ease`; 150 ms for hover/focus/press changes; 400 ms for reveals. **GSAP ScrollTrigger is used on the landing page only** (opacity + 12 px rise, once, `start: "top 85%"`; no parallax, scrub or pinning). In the app, CSS transitions only; dialogs and toasts fade 150 ms. The canvas has no decorative motion (cursor interpolation is functional). `prefers-reduced-motion: reduce` disables GSAP and all non-essential transitions.

#### 13.0.7 Whiteboard canvas appearance

* Workspace background `#000000` with a **dot grid**: 1 px dots in neutral at 10 % opacity every 24 world units, fading out below 40 % zoom; a faint ruled line every 120 units (neutral at 6 %). The grid follows pan/zoom.
* Default ink `#F1F5F9`. Selection: 1.5 px primary outline with 8 px square handles (radius 0, black fill, primary border). Eraser ring: 1 px dashed neutral.
* Sticky notes: pastel fill from the notes palette, `#050505` text, `--shadow-1`-style drop shadow, square corners.
* Remote cursors: arrow in the participant's colour plus a pill label (radius 9999, `#050505` text, `label-sm`).
* No blur/glass on the drawing surface (performance); glass is for the surrounding chrome only.

#### 13.0.8 Content palettes

Defined in §13.5 (ink, sticky notes, presence). They are *content*, not UI chrome (D-26).

#### 13.0.9 Resolutions of DESIGN.md ambiguities

| # | DESIGN.md says | Resolution |
|---|---|---|
| 1 | "Light mode" in prose; all tokens are dark | **Dark** (D-24, Q-15) |
| 2 | Button/card radius `0px`, yet a 4/5/10/12/9999 family is listed | Buttons and cards 0; family used for smaller chrome (D-25, Q-14) |
| 3 | Button `padding: 0px` | Treated as an extraction artefact; use spacing tokens 12 × 18 and min-height 44 px (Q-16) |
| 4 | `text-secondary` `#050505` | It is **ink for light fills** (mint/peach/primary cards, badges, notes), not "muted text". Muted text on dark = neutral at 65 % |
| 5 | Border `#27272A` | ≈ 1.2 : 1 against surface — fine for decorative dividers, **fails 3 : 1 for form-control boundaries**; controls use neutral at 45 % (derived from the neutral role, no new hue) |
| 6 | Primary/secondary button border `0 0.67px 0 0` (right edge only) | Kept as written; it separates buttons placed side by side. A lone button shows no visible border |
| 7 | No error/destructive colour | One semantic `danger` `#FF6B6B` (D-26) |
| 8 | "Bounded" content width without a value | 1200 px max (Q-17) |
| 9 | Only `label-md` (20 px) for labels | Derived `label-sm` 14 px for dense chrome (same family, weight, case, tracking) |
| 10 | Patrick Hand is regular-weight only; spec asks 700 | Browser synthesises bold; accepted as specified |
| 11 | Design is named "Space" | Brand in UI is **Boardly** (Q-18) |
| 12 | Only one display size (42 px) | No larger display size is introduced; hero uses `display-lg` |

#### 13.0.10 Visual review checklist (every UI PR / module sign-off)

- [ ] Only tokens used — no raw colours, radii, shadows, fonts, spacing
- [ ] Layout is on the 12 px rhythm, inside the bounded grid
- [ ] Surfaces are glass recipes; shadows/blur from the three recipes only
- [ ] Buttons/cards square; small chrome uses the allowed radius family
- [ ] Solar Linear icons only
- [ ] Headlines Chewy, labels Patrick Hand uppercase, body system font
- [ ] Accent colours used for emphasis only; no extra accent hues in chrome
- [ ] Motion minimal, `ease`, reduced-motion respected
- [ ] Focus ring visible; contrast checked; touch targets ≥ 44 px
- [ ] Loading, empty, error and offline states designed (§13.3)

#### 13.0.11 How the landing-page layout carries over to every other page

| Page / element | Reuses from the landing page |
|---|---|
| **Login / Register** | Dark grid background; one centred **glass card** (max 440 px, padding 25); `display-lg` title; `label-md` field labels; primary button full width; link buttons for secondary actions; same nav bar (logo + back to home) |
| **Dashboard `/boards`** | Same nav bar (signed-in variant: avatar menu); bounded container; **strong grid of board cards** (4 → 2 → 1 columns) using glass cards, role badge top-right; empty state = `feature` card with CTA; section header = eyebrow + `display-lg` |
| **Join `/join/:code`** | Centred glass card like auth; board name in `display-lg`; role shown as a role badge; primary *Join board* button |
| **Share dialog / members** | Glass dialog (radius 12), `label-md` headings, tabs, ruled list rows with hairline separators, role badges |
| **Board page chrome** | Glass top bar (like the landing nav), glass floating toolbar and style panel (`--shadow-3`), glass zoom control and outline panel; icon buttons with primary-fill active state |
| **Error pages 403/404** | Centred `feature` card (peach) with `display-lg` message and primary button |
| **Toasts, tooltips, menus** | Component specs in §13.0.5 |
| **Footer / legal strings** | Landing footer pattern (only on public pages) |

---

### 13.1 Screen inventory

| Route | Screen | Auth | Notes |
|---|---|---|---|
| `/login`, `/register` | Auth forms | public | Redirect to `next` param (e.g. `/join/CODE`) after success |
| `/` | **Landing page** | public (signed-in users see *Open boards*) | M17 |
| `/boards` | Dashboard | user | M4 |
| `/join/:code` | Join confirmation | user (redirect to login if needed) | M3 |
| `/board/:boardId` | Whiteboard | member | M5–M13 |
| `/403`, `/404` | Error pages | any | M13 |

### 13.2 Board page wireframe (desktop — structure only; all visual styling per §13.0)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ← Boards  [Board name ✎]  ● Connected  ✓ All changes saved   (A)(S)(M) +2 │ Share  Export  (You ▾)
├────┬─────────────────────────────────────────────────────────────┬───────┤
│ V  │                                                             │Outline│
│ P  │                      CANVAS                                 │ panel │
│ R  │            (Alex)↖ cursor                                   │(toggle)
│ O  │                                                             │       │
│ L  │                                                             │       │
│ A  │                                                             │       │
│ T  │            [Style panel: ● ● ● ● … width fill]              │       │
│ N  │                                                             ├───────┤
│ E  │ ↶ ↷                                       [ − 100% + ⤢ ]    │       │
└────┴─────────────────────────────────────────────────────────────┴───────┘
```

### 13.3 State inventory (every view must define these)

| View | Loading | Empty | Error | Offline / read-only |
|---|---|---|---|---|
| Dashboard | skeleton cards | CTA to create/join | retry banner | — |
| Board | "Loading board…" skeleton with spinner | blank canvas + hint strip | 403/404 pages, retry | amber banner, queued edits; viewer badge "View only" |
| Share dialog | spinner in lists | "No active links" | inline error + retry | disabled if offline |
| Join page | spinner | — | invalid/expired message | — |

### 13.4 Copy tone & feedback

Short, plain, active ("Link copied", "You joined *Sprint planning* as an editor", "You have view-only access"). Errors say what happened and what to do next. Never expose internal codes to end users (log them).

### 13.5 Content palettes (ink, notes, presence)

Whiteboard *content* colours (D-26). All are legible on the `#000000` workspace. The first four ink swatches are the core Space accents so the product's brand colours are always at hand.

**Ink (12 + custom hex):** `#F1F5F9` (default) · `#13A8FF` · `#A8EFCF` · `#FFC4A6` · `#FF6B6B` · `#FFA94D` · `#FFE066` · `#69DB7C` · `#748FFC` · `#B197FC` · `#F783AC` · `#868E96`

**Sticky notes (7, colour-coding for FR-06; text always `#050505`):** mint `#A8EFCF` (default) · peach `#FFC4A6` · sky `#13A8FF` · yellow `#FFE066` · pink `#F783AC` · violet `#B197FC` · white `#F1F5F9`

**Presence / cursor colours (12, distinct; label text `#050505`):** `#13A8FF` `#A8EFCF` `#FFC4A6` `#FF6B6B` `#FFE066` `#69DB7C` `#748FFC` `#B197FC` `#F783AC` `#FFA94D` `#22D3EE` `#E599F7`

---

## 14. Non-functional targets and verification

| NFR | Quantified target | How verified | Module |
|---|---|---|---|
| NFR-01 Performance | Stroke relay p95 ≤ 150 ms / p99 ≤ 300 ms; cursor p95 ≤ 100 ms (20 users, same region); local input→pixel < 1 frame (≤ 16 ms); ≥ 55 fps desktop / 30 fps tablet with 5 000 elements | Load bots with timestamped events; Chrome Performance traces | M8, M5, M14 |
| NFR-02 Scalability | 20 users/board (cap 50), 100 active boards/instance, 5 000 typical / 20 000 max elements, board join p95 ≤ 3 s at 5 000 elements, DB queries indexed; documented path to Redis adapter + sticky LB | Load test, `explain()`, big-board seed | M10, M14 |
| NFR-03 Security | 100 % of non-public routes enforce authn+authz; secrets absent from repo/history/bundle | Route audit script, socket abuse tests, gitleaks | M14, M1, M3 |
| NFR-04 Reliability | Acked op ⇒ durable; client disconnect loses ≤ 1 uncommitted gesture; server restart = 0 acked loss | Kill-9 test, network cut test | M10 |
| NFR-05 Usability | New user completes core flow < 3 min unaided (3-person test); every action has visible feedback (checklist of ≥ 25 actions) | Usability test, feedback checklist | M13 |
| NFR-06 Compatibility | Chrome/Edge/Firefox/Safari latest-2; iPad Safari & Android Chrome ≥ 768 px; touch + pen | Manual matrix + Playwright (Chromium, Firefox, WebKit) | M13 |
| NFR-07 Accessibility | All controls keyboard-reachable & labelled; axe 0 critical/serious; contrast AA | axe-core in Playwright; keyboard walkthrough | M13 |
| NFR-08 Maintainability | ESLint clean; modules per §7.3; README/SETUP/ARCH docs; coverage gates | CI, fresh-clone drill | M0, M16 |

---

## 15. Security specification

| # | Control | Detail |
|---|---|---|
| S-01 | Password storage | bcrypt cost ≥ 12 (or argon2id); password policy §8.8; never logged |
| S-02 | Token model | Access JWT 15 min (header, memory only); refresh opaque token hashed in DB, httpOnly + SameSite=Strict + Secure cookie, rotation + reuse detection |
| S-03 | AuthN on REST | `authenticate` on every route except health/register/login/refresh |
| S-04 | AuthZ (RBAC) | `requireBoardRole(min)` + shared `can(role, action)` table; **404 for non-members** to avoid existence leaks |
| S-05 | AuthN/Z on sockets | Handshake JWT; membership & role verified in DB on `board:join`; role re-checked on every mutating event from `socket.data`; live updates on role change/removal |
| S-06 | Input validation | Zod on every REST body/query/param and every socket payload; reject non-finite numbers, oversize arrays/strings, unknown types; colour values matched against `^#[0-9A-Fa-f]{6}$` |
| S-07 | NoSQL injection | No raw operator objects from clients (Zod strips `$`/`.` keys); Mongoose strict mode; `express-mongo-sanitize` as defence-in-depth |
| S-08 | XSS | React escapes UI text; element text is drawn on canvas / placed in `textarea.value` — never `innerHTML`; CSP header with `default-src 'self'` and websocket origin allowlist |
| S-09 | CSRF | Access token via header (not cookie) ⇒ API immune; refresh cookie is `SameSite=Strict` with path `/api/auth` and requires JSON `Content-Type`; Origin header checked on `/auth/refresh` and `/auth/logout` |
| S-10 | CORS & origins | Explicit `CLIENT_ORIGIN` allowlist for REST and Socket.IO |
| S-11 | Rate limiting | Auth 10/15 min; join/preview 20/10 min; global API 300/min/IP; socket token bucket (§8.8) |
| S-12 | Invite security | 50-bit CSPRNG codes, expiry, revocation, max-uses, role pinned server-side, rate-limited redemption |
| S-13 | Transport | HTTPS/WSS in production; `helmet`; HSTS |
| S-14 | Secrets | Only via env; `.env*` ignored; `.env.example` has placeholders; gitleaks pre-commit + CI; boot-time validation |
| S-15 | Logging | Structured, no tokens/passwords/cookies; request id; security events (auth failures, forbidden ops, rate limits) logged |
| S-16 | Error handling | Central handler; generic 500s to clients; no stack traces in production |
| S-17 | Resource limits | JSON body 100 kB; socket payload 1 MiB; ops/batch 100; strokes 5 000 pts; elements/board 20 000; members/board 50 |
| S-18 | Dependencies | Lockfile, `npm audit` in CI, Dependabot/Renovate |

---

## 16. Testing and acceptance

### 16.1 Test pyramid

| Level | Tooling | Scope |
|---|---|---|
| Unit | Vitest/Jest | geometry, hit-test, RDP, viewport, throttlers, op queue, history, schemas, role matrix |
| API integration | Supertest + test Mongo | auth, boards, invites, members, authorisation matrix |
| Socket integration | `socket.io-client` bots | join, ops, presence, enforcement, reconnect, idempotency |
| E2E | Playwright (2+ browser contexts) | all acceptance criteria below |
| Non-functional | Artillery/bots, Lighthouse, axe | latency, scale, a11y |
| Manual | checklist | tablet, Safari, keyboard-only, flaky network |

### 16.2 Official acceptance criteria — executable scripts

| AC | Setup | Steps | Pass condition |
|---|---|---|---|
| **AC-01** | Owner has board + an *editor* link and a *viewer* link; User B logged in | B opens editor link → admitted; repeat with a fresh user C and viewer link | B has Editor badge and active toolbar; C has Viewer badge and disabled tools; invalid code shows error |
| **AC-02** | A and B joined same board (separate contexts) | A draws a stroke | Stroke visible on B within latency target, no reload; pixel/element count equal on both |
| **AC-03** | A and B on board | A adds note, types text, drags it to a new position, releases | B sees the note at the new position with same text/colour; DB has final coordinates |
| **AC-04** | A, B, C on board | A moves pointer across canvas | B and C see a cursor labelled with A's display name in A's colour, tracking movement; disappears when A leaves |
| **AC-05** | Board has strokes/shapes/notes/text | A closes browser fully, reopens, opens board from Dashboard | All elements identical in position, style, order |
| **AC-06** | Viewer V on board; owner O present | V tries each tool and shortcuts; also sends forged `ops:submit` via console | UI blocks actions (disabled/ignored); server returns `FORBIDDEN`; O's and V's canvases and DB unchanged |

### 16.3 Team-defined acceptance criteria (cover SRS items without an AC)

| AC | Ref | Criterion |
|---|---|---|
| **AC-07** | FR-01 | Given a registered user, when they create a board, then they are its owner and see owner-only controls (Share, rename, delete). |
| **AC-08** | FR-04 | Given an editor, when using pen, rectangle, ellipse, line, arrow, text, colour selection and eraser, then each produces the expected element and the eraser removes only touched elements. |
| **AC-09** | FR-09 | Given a user drew three strokes, when they undo twice and redo once, then two strokes remain for all participants and other users' content is untouched. |
| **AC-10** | FR-10 | Given a user owns two boards and joined one, when opening the Dashboard, then all three are listed with correct roles; filters work. |
| **AC-11** | FR-11 | Given a board with mixed content, when exporting, then a PNG downloads containing all content (no cursors/handles). |
| **AC-12** | NFR-03 | Given no/invalid token or insufficient role, when calling any protected REST endpoint or socket event, then it is rejected (401/403/404 or socket error) and no data changes. |
| **AC-13** | NFR-04 | Given acknowledged work by user B, when B's connection drops abruptly, then that work remains visible to others and in the DB; on B's return it is present. |
| **AC-14** | M8 | Given the server restarts during a session, when clients reconnect, then they resync automatically with no duplicate or missing elements and queued local edits are applied once. |
| **AC-15** | FR-03 | Given the owner changes a participant from viewer to editor (and back) while connected, then their permissions switch immediately without reload. |

---

## 17. Delivery plan, mid-point plan, team workflow

### 17.1 Illustrative 10-week mapping (adjust when Q-01 is answered; keep the percentages)

| Week | % | Focus | Modules | Milestone |
|---|---|---|---|---|
| 1 | 0–10 | Foundation; design system | M0, M17 | `server/` + `shared/` scaffolded; tokens, base components and landing page live |
| 2 | 10–20 | Auth, boards & invites | M1, M2, M3 (REST) | Register/login, create board, create/redeem invite (Atlas set up at start of M1) |
| 3 | 20–30 | Dashboard; canvas engine | M3 UI, M4, M5 | Dashboard live; pan/zoom/render |
| 4 | 30–40 | Tools | M6 | Pen/shapes/text/eraser/select (local) |
| 5 | 40–50 | Notes; socket infra | M7, M8 (server+client core) | Notes local; two-client strokes syncing |
| 6 | 50–60 | Sync + persistence | M8, M10 | **Mid-point review: FR-01, 02, 04, 05 (+06/08)** |
| 7 | 60–70 | Collaboration depth | M9, M3 live roles, reconnection | Cursors, role changes live |
| 8 | 70–80 | History & export | M11, M12 | Undo/redo, PNG |
| 9 | 80–90 | Hardening | M13, M14, M15 | Perf/security/a11y results |
| 10 | 90–100 | Docs & demo | M15, M16 | Final demo, docs, buffer |

### 17.2 Suggested work-streams (so contribution is naturally distributed)

| Stream | Owns | Typical modules |
|---|---|---|
| **A — Identity & rooms** | Auth, boards, invites, members, dashboard (API + UI) | M1–M4 |
| **B — Canvas & tools** | Engine, tools, notes, export | M5–M7, M12 |
| **C — Realtime & data** | Socket server/client, sync, persistence, load tests | M8, M10, M14 (perf) |
| **D — Experience & quality** | Design system + landing page, presence/cursors, undo/redo, UI shell, a11y, tests, docs/demo | M17, M9, M11, M13, M15, M16 |

Rotate: each member also reviews at least one other stream's PRs and contributes to docs. With fewer than four people, merge adjacent streams (A+D, B+C).

### 17.3 Mid-point (≈ 60 %) readiness checklist

- [ ] FR-01: create board → owner (AC-07)
- [ ] FR-02: join by link **and** by code (AC-01), roles stored and shown
- [ ] FR-04: all tools incl. eraser and colours (AC-08)
- [ ] FR-05: live sync between two browsers (AC-02)
- [ ] Stretch: FR-06 notes live (AC-03), FR-08 persistence (AC-05)
- [ ] Repo accessible; history intact; commits from **every** member across multiple weeks — ⚠ needs git + a hosted repo, which C-2 postpones (R13)
- [ ] 3–5 min screen recording rehearsed against `DEMO_SCRIPT.md` (two real browser windows; seed script ready)
- [ ] Status note written (done / in progress / blocked / scope concerns)
- [ ] README/SETUP verified from a fresh clone

### 17.4 Git workflow (commit-history evidence)

> **Deferred (C-2).** No GitHub, PRs or CI for now. This section becomes active when git and a remote are introduced — which must happen **before ≈ 50 %** so the mid-point review can see a real, distributed commit history (R13). Until then, keep work in small, module-sized units so history can start clean.

* Branches: `main` (always green), `feat/<module>-<short>`, `fix/…`, `docs/…`. No direct pushes to `main`.
* **Small, frequent commits** (daily); Conventional Commits with module scope (`feat(m8): batch ops with 50ms window`).
* Pull requests ≥ 1 review; PR template: summary, module/rule IDs covered, screenshots/GIF for UI, test evidence, docs updated?, DoD checklist.
* No history rewriting on `main`; no giant "initial dump" commits; no committed secrets (hooks enforce).
* Issues/board: one issue per task ID in §9 (e.g., `B3.2`), labelled by module and priority.

### 17.5 Definition of Done (every PR)

1. Meets the rule IDs it claims; edge cases in the module spec handled.
2. Unit/integration tests added; `npm test` and `npm run lint` pass locally (CI deferred, C-2).
3. Authorisation verified on server for any new endpoint/event (never UI-only).
4. Works with two browser windows if it touches shared state.
5. Keyboard reachable + labelled if it adds UI; feedback state shown for the action.
6. Docs updated (README/API/REALTIME_EVENTS/DATA_MODELS as applicable).
7. No secrets, no `console.log` leftovers, no dead code.

---

## 18. Risks and mitigations

| # | Risk | Likelihood / Impact | Mitigation |
|---|---|---|---|
| R1 | Sync bugs: out-of-order/duplicate ops, ghost elements | High / High | Idempotent ops, `rev`, snapshot-on-join, `board:resync`, early two-browser tests, socket integration suite |
| R2 | Drawing jank with many elements or on tablets | Med / High | Two-layer canvas, culling + spatial index, coalesced events, RDP, perf harness from M5 day 1 |
| R3 | Mongo write load / latency under many strokes | Med / Med | Broadcast before persist, batching, bulkWrite, per-element docs + indexes, load tests; fallback write-behind cache (M10-12) |
| R4 | Scope creep into "extra tools" | High / Med | Priority tiers §6.1; guideline "performance and saving over extras" |
| R5 | Mid-point lacks FR-05 because sync slipped | Med / High | Phase plan finishes M8 before 60 %; start socket infra in week 5; demo falls back to strokes-only sync |
| R6 | Unequal contribution visible in commit history | Med / Med | Work-streams, small PRs, rotation, early checkpoint of commit distribution |
| R7 | Invite code brute force / link leakage | Low / High | 50-bit codes, rate limits, expiry/revoke, viewer-by-default in UI |
| R8 | Free-tier hosting sleeps/limits WebSockets | Med / Med | Demo locally by default; host on a provider with WebSocket support; keep-alive note in SETUP |
| R9 | Safari/iPad pointer & canvas quirks | Med / Med | Pointer Events only, early real-device tests, DPR cap |
| R10 | Accessibility on canvas under-delivered | Med / Med | Outline panel + keyboard model scheduled in M13, axe in CI |
| R11 | Token expiry mid-session drops collaborators | Med / Med | Refresh → reconnect flow tested (AC-14), single-flight refresh |
| R12 | Ambiguity in SRS interpreted differently by assessors | Med / Med | §5 decisions recorded; confirm Q-01/Q-11/Q-12 early with the team leader |
| R13 | **No git/GitHub until later conflicts with the SRS mid-point requirement** (repo link, full commit history, distributed contribution) | High / High | Introduce local git + a remote by ≈ 50 %; commit module-by-module from then on; avoid a single "initial dump" commit; decide hosting (Q-19) early |
| R14 | DESIGN.md ambiguities (dark vs light, radii, padding) cause UI rework | Med / Med | Resolutions in §13.0.9; owner sign-off on the landing page and `/_design` showcase (M17 gate) before other UI modules start |

---

## 19. Traceability matrix

| SRS item | Modules | REST / Socket surface | Tests (AC) |
|---|---|---|---|
| **FR-01** create board, ownership | M2 (M1) | `POST /boards` | AC-07 |
| **FR-02** join by link / code | M3 | `GET /invites/:code`, `POST /invites/:code/join`, `POST /join` | AC-01 |
| **FR-03** edit / view-only | M3, M8, M6 (read-only UI) | member/role endpoints; `ops:submit` authz; `member:role-changed` | AC-06, AC-15 |
| **FR-04** pen, shapes, text, colour, eraser | M5, M6 | (ops) | AC-08 |
| **FR-05** sync canvas changes | M8, M10 | `ops:submit/applied/ack`, `stroke:progress` | AC-02, AC-14 |
| **FR-06** notes add/move/edit/colour | M7 (+M8) | `ops` with `type:'note'`; `element:preview` | AC-03 |
| **FR-07** cursors + display names | M9 | `cursor:move/update`, `presence:*` | AC-04 |
| **FR-08** persist & restore | M10 | `board:join` snapshot; `elements` collection | AC-05 |
| **FR-09** undo / redo | M11 | (ops, inverse) | AC-09 |
| **FR-10** board list | M4 | `GET /boards` | AC-10 |
| **FR-11** PNG export | M12 | client-only | AC-11 |
| **NFR-01** performance | M5, M8, M14 | throttling §12.6 | load test report |
| **NFR-02** scalability | M10, M14 | indexes, caps | load/big-board tests |
| **NFR-03** security | M1, M3, M14 (+M0) | all endpoints/events | AC-12 + audit scripts |
| **NFR-04** reliability | M10, M8 | ack-after-persist; replay | AC-13, AC-14 |
| **NFR-05** usability | M13 | feedback states §13.3 | usability test + checklist |
| **NFR-06** compatibility | M13, M5 | — | browser/tablet matrix |
| **NFR-07** accessibility | M13 | — | axe + keyboard walkthrough |
| **NFR-08** maintainability | M0, M16, M15 | — | CI, fresh-clone drill |
| **C-4 / C-5** design system & landing page | M17 (consumed by M13 and all UI modules) | — | Owner sign-off + §13.0.10 checklist |
| **§7** mid-point | M0–M8, M10 core, M17 | — | §17.3 checklist |
| **§8** deliverables | M16 | — | docs review + live demo |

---

## 20. Appendices

### Appendix A — Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Select / Pen / Rectangle / Ellipse / Line / Arrow / Text / Note / Eraser | `V` / `P` / `R` / `O` / `L` / `A` / `T` / `N` / `E` |
| Hand (pan) | `H` or hold `Space` + drag |
| Zoom in / out / reset / fit | `+` / `-` / `0` / `1` (fit all) ; `Ctrl/⌘ + wheel`, pinch |
| Undo / Redo | `Ctrl/⌘+Z` / `Ctrl/⌘+Shift+Z` or `Ctrl+Y` |
| Delete selection | `Delete` / `Backspace` |
| Nudge selection | Arrow keys (1 unit), `Shift+Arrow` (10) |
| Cycle selection (keyboard) | `Tab` / `Shift+Tab` (canvas focused) |
| Edit selected text/note | `Enter` (commit: `Ctrl+Enter` or `Esc`) |
| Deselect / cancel gesture | `Esc` |
| Constrain (square, circle, 15° line) | hold `Shift` while dragging |
| Export PNG | `Ctrl/⌘+Shift+E` |
| Show shortcuts | `?` |
| Toggle Outline panel | `Ctrl/⌘+\` |

Shortcuts are disabled while typing in an input/textarea. In view-only mode only Hand/zoom/export/shortcuts-help work.

### Appendix B — Example wire payloads

```jsonc
// board:join ack
{ "ok": true, "role": "editor",
  "you": { "userId": "u1", "displayName": "Sam", "color": "#13A8FF" },
  "presence": [ { "userId": "u2", "displayName": "Maya", "color": "#E11D48", "role": "owner" } ],
  "elements": [ { "id": "s_1", "type": "stroke", "z": 1, "rev": 1, "createdBy": "u2",
                  "data": { "x": 100, "y": 80, "points": [0,0,3.2,1.5,6,4], "color": "#F1F5F9", "width": 4, "opacity": 1 } } ],
  "serverTime": 1790000000000 }

// ops:submit
{ "boardId": "b1", "batchId": "bt_9",
  "ops": [ { "opId": "o_1", "kind": "create", "id": "n_7", "type": "note", "z": 14,
             "data": { "x": 300, "y": 200, "w": 200, "h": 200, "text": "Idea", "color": "#A8EFCF", "fontSize": 18 } } ] }

// ops:ack
{ "batchId": "bt_9", "results": [ { "opId": "o_1", "status": "ok", "rev": 1 } ] }

// viewer forged submit → rejection
{ "batchId": "bt_10", "results": [ { "opId": "o_2", "status": "rejected", "reason": "FORBIDDEN" } ] }

// cursor
{ "boardId": "b1", "x": 412.5, "y": 133.0 }   // →  cursor:update { "userId":"u1","x":412.5,"y":133 }
```

### Appendix C — Validation cheat-sheet (server and client share Zod schemas)

| Field | Rule |
|---|---|
| email | RFC-valid, ≤ 254, lowercased |
| password | 8–128, ≥ 1 letter + ≥ 1 digit |
| displayName | 2–40 after trim |
| board name | 1–80 after trim |
| invite code | `^[A-HJ-NP-Z2-9]{10}$` after normalisation |
| colour | `^#[0-9A-Fa-f]{6}$` |
| numbers | finite, within ±50 000 (coords), width 1–24, fontSize 8–96, note w/h 120–600 |
| text/note text | ≤ 1 000 chars, control chars stripped (keep `\n`) |
| stroke points | even length, ≤ 10 000 numbers (5 000 points) |
| ops/batch | ≤ 100 |

### Appendix D — Seed data for demos/tests (`npm run seed`)

Users: `maya@boardly.test`, `sam@boardly.test`, `alex@boardly.test` (passwords from `SEED_PASSWORD` env, not committed). Board "Sprint planning" owned by Maya with ~40 elements (strokes, shapes, 6 notes in different colours), an active *editor* invite and *viewer* invite printed to console. A second "Stress test" board with 5 000 generated elements.

### Appendix E — Glossary

**Op** — atomic element change · **Preview** — non-persisted in-flight update · **Ghost stroke** — remote in-progress stroke before commit · **Snapshot** — full element list sent on join · **rev** — per-element server revision counter · **World coordinates** — canvas-independent coordinates of elements · **LWW** — last-writer-wins · **RDP** — Ramer–Douglas–Peucker line simplification · **RBAC** — role-based access control · **DPR** — device pixel ratio.

### Appendix F — Change control

Changes to this PRD (scope, decisions D-xx, constants §8.8, protocol §11) are made by PR to `docs/PRD.md`, referencing the affected module/rule IDs and updating the traceability matrix. Resolved open questions Q-xx are moved into §5.5 as new decisions.

---

*End of document — Boardly PRD v1.0*
