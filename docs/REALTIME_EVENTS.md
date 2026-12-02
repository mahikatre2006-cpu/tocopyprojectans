# Real-time events

Everything Boardly sends over the live connection (Socket.IO). The names are defined once in
[`shared/src/events.js`](../shared/src/events.js); the payload rules are the Zod schemas in
[`shared/src/schemas/socket.js`](../shared/src/schemas/socket.js) and `element.js`. A test
(`server/test/docs.test.js`) fails if an event or a rejection reason exists in the code but is missing
from this page.

## Connecting

```js
const socket = io("http://localhost:4000", { auth: { token: accessToken } });
```

The server checks the access token (the same short-lived token the REST API uses) before the connection
is accepted. A bad connection is refused with a `connect_error` whose `error.data.code` is:

| Code              | Meaning                                | What the client does                  |
| ----------------- | -------------------------------------- | ------------------------------------- |
| `UNAUTHENTICATED` | No token, or a token that is not valid | Go to the login page                  |
| `TOKEN_EXPIRED`   | The token has expired                  | Refresh the token, then connect again |

Being connected is **not** being on a board: a person only receives a board's events after a successful
`board:join`, and one connection can be on one board at a time.

## Reading this page

- **Direction** — `C→S` client to server, `S→C` server to client.
- **Ack** — the client passes a callback and gets the reply in it (`socket.emitWithAck`).
- **Reliable** — delivered in order or the connection is closed. **Volatile** — may be dropped when the
  connection is busy; used for things that are out of date a moment later (cursors, live strokes).
- **Who** — the role needed. Owner and editor can change the board; viewer can only look.

## The events

### Opening and closing a board

| Event                  | Dir | Delivery | Who         | Payload and answer                                                                                          |
| ---------------------- | --- | -------- | ----------- | ----------------------------------------------------------------------------------------------------------- |
| `board:join`           | C→S | ack      | any member  | `{ boardId }`. See "Joining" below.                                                                         |
| `board:leave`          | C→S | ack      | any         | `{}` (or nothing). Reply `{ ok: true }`. Also happens by itself when the connection closes.                 |
| `board:snapshot-chunk` | S→C | reliable | the joiner  | `{ boardId, snapshotId, seq, elements, last }`. The rest of a big board, after the `board:join` reply.      |
| `board:resync`         | S→C | reliable | the room    | `{ boardId }`. "Your copy may be wrong: load the board again" (`board:join` the same board). See "Healing". |
| `board:renamed`        | S→C | reliable | the room    | `{ boardId, name }`. Sent when the owner renames the board over REST.                                       |
| `board:deleted`        | S→C | reliable | each person | `{ boardId }`. The board is gone; the person is removed from the room.                                      |

### Saved changes

| Event         | Dir | Delivery | Who           | Payload                                                                                                |
| ------------- | --- | -------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| `ops:submit`  | C→S | ack      | editor, owner | `{ boardId, batchId, ops }`. 1 to 100 operations. The reply is the same as `ops:ack`, plus `ok: true`. |
| `ops:ack`     | S→C | reliable | the sender    | `{ batchId, results }`: what happened to each operation (also delivered as the callback reply).        |
| `ops:applied` | S→C | reliable | everyone else | `{ boardId, by, ops }`: the changes that were accepted, so others can show them.                       |

### Live previews (never saved)

| Event             | Dir  | Delivery | Who           | Payload                                                                                                            |
| ----------------- | ---- | -------- | ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `stroke:progress` | both | volatile | editor, owner | C→S `{ boardId, id, style, pts, seq, start?, end?, cancel? }`; S→C the same without `boardId`, plus `by` (userId). |
| `element:preview` | both | volatile | editor, owner | C→S `{ boardId, id, kind: "patch" \| "editing", patch? }`; S→C the same without `boardId`, plus `by`.              |

### Cursors and people

| Event            | Dir  | Delivery | Who        | Payload                                                                                            |
| ---------------- | ---- | -------- | ---------- | -------------------------------------------------------------------------------------------------- |
| `cursor:move`    | C→S  | volatile | any member | `{ boardId, x, y }` in board units (±50 000).                                                      |
| `cursor:update`  | S→C  | volatile | the others | `{ userId, x, y }`. Name and colour come from the people list, never from this message.            |
| `cursor:leave`   | both | reliable | any member | C→S `{ boardId }`; S→C `{ userId }`. The pointer left the board.                                   |
| `presence:join`  | S→C  | reliable | the others | `{ userId, displayName, color, role, connections }`. A person arrived (not sent for a second tab). |
| `presence:leave` | S→C  | reliable | the room   | `{ userId }`. The person's last connection to this board closed, or they were removed.             |
| `presence:role`  | S→C  | reliable | the room   | `{ userId, role }`. Somebody's role changed (so avatars and the People list update).               |

### Membership (to the affected person)

| Event                 | Dir | Delivery | Payload                                                                   |
| --------------------- | --- | -------- | ------------------------------------------------------------------------- |
| `member:role-changed` | S→C | reliable | `{ boardId, role }`. Your role changed: tools switch at once, no reload.  |
| `member:removed`      | S→C | reliable | `{ boardId }`. You were removed (or left): you are taken out of the room. |

### Errors

| Event   | Dir | Payload                             | When                                                                                    |
| ------- | --- | ----------------------------------- | --------------------------------------------------------------------------------------- |
| `error` | S→C | `{ code: "RATE_LIMITED", message }` | A connection kept going over its limits (see "Limits") and is about to be disconnected. |

## Joining a board

`board:join` with `{ boardId }`. The database decides: a board that does not exist and a board you are
not a member of answer the same way. The reply is one of:

```js
{ ok: true,
  role: "editor",                                   // your role right now
  you: { userId, displayName, color },
  elements: [ { id, type, z, rev, data }, ... ],    // in drawing order; the first chunk of a big board
  snapshot: { id, more: true, total },              // only for a big board: the rest follows
  presence: [ { userId, displayName, color, role, connections }, ... ],
  serverTime: 1761320000000 }

{ ok: false, code: "VALIDATION" }   // boardId is not a board id
{ ok: false, code: "NOT_FOUND" }    // no such board, or you are not a member
{ ok: false, code: "BOARD_FULL" }   // 50 people are already on it
{ ok: false, code: "INTERNAL" }     // the server hit a problem (it is logged)
```

The server puts the person **in the room first**, then reads the board, so nothing drawn during a slow
read is missed; the client holds such changes back and applies the newer ones after the board arrives.
A board with 5 000 elements or more is sent in chunks of 1 000: the reply holds the first chunk, then
`board:snapshot-chunk` messages follow with `seq` 1, 2, … and `last: true` on the final one. A chunk
whose `snapshotId` is not the latest is ignored (the person joined again meanwhile).

## Operations (`ops:submit`)

Every saved change is one of three operations. Each may carry an `opId` (up to 64 characters) so the
answer can say which one it is about.

```js
{ opId, kind: "create", id, type, z, data }   // add an element (retrying the identical create is harmless)
{ opId, kind: "update", id, patch }           // change some fields; different fields by two people both win
{ opId, kind: "delete", id }                  // remove it (deleting something already gone is fine)
```

`type` is `stroke`, `shape`, `text` or `note`; `data` and `patch` follow the rules in
[`DATA_MODELS.md`](DATA_MODELS.md). Operations are checked **one by one**: a bad one is refused without
refusing its neighbours.

The answer (`ops:ack` and the callback reply):

```js
{ batchId, results: [ { opId, status: "ok", rev: 3 },
                      { opId, status: "rejected", reason: "VALIDATION" } ] }
```

or, when the whole message is refused, `{ ok: false, code }` with `VALIDATION` (the envelope is wrong) or
`NOT_JOINED` (the person has not joined that board on this connection).

### Why an operation can be rejected

| Reason              | Meaning                                                                                |
| ------------------- | -------------------------------------------------------------------------------------- |
| `FORBIDDEN`         | The person is a viewer, or was demoted (the role is read fresh on every batch)         |
| `VALIDATION`        | The operation is not valid (shape, number ranges, colour, text length, unknown fields) |
| `NOT_FOUND`         | An update for an element that does not exist                                           |
| `CONFLICT`          | A create with an id that exists with different content (a different person or data)    |
| `BOARD_LIMIT`       | The board already has 20 000 elements                                                  |
| `RATE_LIMITED`      | The connection sent changes faster than allowed                                        |
| `PERSIST_FAILED`    | The change could not be saved; nothing was stored and the sender should send it again  |
| `PAYLOAD_TOO_LARGE` | More than 100 operations in one batch                                                  |

### Ordering and saving

- Batches for one board are processed **one after another** in arrival order. Batches that wait while
  one is being saved are saved **together** (one read, one write), each caller still getting its own
  answer. A person's own operations never swap places.
- Others hear about accepted changes (`ops:applied`) **before** the save finishes, to keep the delay low.
  If the save then fails, the sender is told `PERSIST_FAILED` and the whole room receives `board:resync`.
- Saving is repeatable: creates are upserts, deletes and field updates can be applied twice. That is what
  makes the client's re-send after a lost answer or a reconnect safe. Every change to an element raises its
  `rev`; clients ignore news older than what they have.
- `rev`, `by` and the other fields on `ops:applied` entries are decided by the server, never copied from
  the sender.

What `ops:applied` carries for each accepted operation:

```js
{ kind: "create", id, type, z, data, rev: 1 }
{ kind: "update", id, patch, rev }          // only the fields that really changed
{ kind: "delete", id }
```

## Healing: `board:resync`

Sent when the server thinks someone's copy may be wrong: a save failed after others were told, a viewer's
client still believed it could edit, or a snapshot could not be streamed. The client reacts by joining the
same board again, which replaces its copy; changes it has not yet had confirmed are shown on top and sent
again. A reconnect after a lost connection works the same way.

## Throttling and limits

| What                      | Rule                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Cursor position           | The client sends at most one every 40 ms (25 per second)                                                       |
| Stroke in progress        | At most one every 50 ms; at most 600 numbers (300 points) per message                                          |
| Drag and resize previews  | At most one every 50 ms                                                                                        |
| Saved changes             | Sent at once when a gesture ends, otherwise in 50 ms batches; at most 100 operations per batch                 |
| Per connection, saved ops | 100 per second, with a burst of 300 (a token bucket)                                                           |
| Per connection, volatile  | 60 per second; the extra ones are silently dropped                                                             |
| Flooding                  | More than 5 batches refused with `RATE_LIMITED` in 10 seconds: an `error` event, then the connection is closed |
| Message size              | 1 MiB; one stroke may have 5 000 points                                                                        |
| People per board          | 50                                                                                                             |

Previews and cursors are **volatile and unchecked beyond their shape**: a missing one is harmless because
the saved change that follows replaces it. A preview that gets no news for 3 seconds (drag) or 5 seconds
(stroke) is dropped by the receiving client, so a drawer who vanishes leaves no ghost. Socket compression is
off on purpose: with it on, the server dropped most volatile messages under load (see
[`TESTING.md`](TESTING.md)).

## Rules that always hold

1. The server never trusts the browser: the board, the membership and the role come from the database;
   every payload is checked with the shared schemas.
2. Previews and cursors only travel to people in the same room, and only from members who are allowed to
   send them (previews: editor or owner; cursors: every member).
3. Only the user id and a position leave the server for a cursor; nothing else about a person is shared.
4. A person removed from a board, or a board that is deleted, is taken out of the room at once and told.
