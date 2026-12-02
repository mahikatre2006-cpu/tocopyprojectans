# Data models

Six MongoDB collections (Atlas), described with [Mongoose](https://mongoosejs.com) in
[`server/src/models/`](../server/src/models). Collections and indexes are created automatically on the
first connection (`initModels`). A test (`server/test/docs.test.js`) fails if a model or an index exists in
the code but is missing here; `server/test/indexes.int.test.js` proves the hot queries use an index.

## How they relate

```
users 1 ──< memberships >── 1 boards 1 ──< elements
  │                            │
  │                            └──< invites
  └──< refreshtokens
```

- A **user** can be on many boards, and a **board** has many users, so that relation is its own
  collection: **memberships** (one document per user and board, holding the role).
- The board's **owner** is stored twice on purpose: `boards.ownerId` (who created it, never changes) and
  a membership with role `owner`. Access checks only ever read memberships.
- **Elements** (what is drawn) and **invites** belong to one board and are deleted with it.
- **Refresh tokens** belong to one user (one document per login session step).

## users

| Field                    | Type   | Notes                                                              |
| ------------------------ | ------ | ------------------------------------------------------------------ |
| `_id`                    | id     |                                                                    |
| `email`                  | string | Lower case, trimmed, at most 254 characters. **Unique.**           |
| `passwordHash`           | string | bcrypt hash. Never selected by default and never sent to a client. |
| `displayName`            | string | 2 to 40 characters (the rule is in the shared schema).             |
| `createdAt`, `updatedAt` | date   | Automatic.                                                         |

Indexes: unique `email`. A user is only ever sent as `{ id, email, displayName, createdAt }`.

## boards

| Field                    | Type   | Notes                                                                                                |
| ------------------------ | ------ | ---------------------------------------------------------------------------------------------------- |
| `_id`                    | id     |                                                                                                      |
| `name`                   | string | 1 to 80 characters.                                                                                  |
| `ownerId`                | id     | The creator. Never changes.                                                                          |
| `elementCount`           | number | How many elements are on the board (checked against the 20 000 limit, repaired after a failed save). |
| `lastActivityAt`         | date   | Last change; written at most every 10 seconds per board.                                             |
| `createdAt`, `updatedAt` | date   | Automatic.                                                                                           |

Indexes: `ownerId`, `lastActivityAt` (descending).

## memberships

One document per (board, user): "this user may open this board with this role".

| Field          | Type | Notes                                                        |
| -------------- | ---- | ------------------------------------------------------------ |
| `boardId`      | id   |                                                              |
| `userId`       | id   |                                                              |
| `role`         | enum | `owner`, `editor` or `viewer`.                               |
| `joinedVia`    | id   | The invite that brought the person in (empty for the owner). |
| `lastOpenedAt` | date | The dashboard sorts by this.                                 |
| `createdAt`    | date | Automatic.                                                   |

Indexes: **unique** `{ boardId, userId }` (one membership per person per board, enforced by the
database), `{ userId, lastOpenedAt: -1 }` (the dashboard list).

## invites

A secret code that lets whoever holds it join a board with a fixed role. Using it creates a membership;
the invite stays so the owner can see how often it was used and turn it off.

| Field       | Type   | Notes                                                                                                   |
| ----------- | ------ | ------------------------------------------------------------------------------------------------------- |
| `boardId`   | id     |                                                                                                         |
| `code`      | string | 10 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, made with a secure random generator. **Unique.** |
| `role`      | enum   | `editor` or `viewer`, never `owner`.                                                                    |
| `createdBy` | id     | The owner who made it.                                                                                  |
| `expiresAt` | date   | `null` means never.                                                                                     |
| `maxUses`   | number | `null` means unlimited.                                                                                 |
| `useCount`  | number | How many times it was used.                                                                             |
| `revokedAt` | date   | Set when the owner turns it off.                                                                        |
| `createdAt` | date   | Automatic.                                                                                              |

The status (`active`, `expired`, `revoked`, `exhausted`) is **computed** from these fields in one place
(`inviteStatus`), never stored. Indexes: `boardId`, unique `code`.

## refreshtokens

One document per issued refresh token. The browser holds a random 256-bit string; **only a keyed hash** is
stored, so a leaked database cannot be used to sign in.

| Field             | Type   | Notes                                                                   |
| ----------------- | ------ | ----------------------------------------------------------------------- |
| `userId`          | id     |                                                                         |
| `tokenHash`       | string | **Unique.**                                                             |
| `family`          | string | One login session. Rotating a token makes a new one in the same family. |
| `expiresAt`       | date   | MongoDB deletes the document after this time (a TTL index).             |
| `rotatedAt`       | date   | Set when the token was swapped for a new one.                           |
| `revokedAt`       | date   | Set when the family is ended.                                           |
| `userAgent`, `ip` | string | For the user's own information.                                         |
| `createdAt`       | date   | Automatic.                                                              |

Using a token that was already rotated (`rotatedAt` set) means it was stolen or replayed: the whole
family is revoked. Indexes: `userId`, `family`, unique `tokenHash`, TTL on `expiresAt`.

## elements

One document per thing drawn on a board.

| Field                    | Type   | Notes                                                                                          |
| ------------------------ | ------ | ---------------------------------------------------------------------------------------------- |
| `boardId`                | id     |                                                                                                |
| `id`                     | string | Made by the browser that drew it (8 to 40 letters, numbers, `-` and `_`), unique on the board. |
| `type`                   | enum   | `stroke`, `shape`, `text` or `note`.                                                           |
| `z`                      | number | Stacking order, higher is on top.                                                              |
| `rev`                    | number | Goes up by one with every change. Clients ignore news older than what they have.               |
| `createdBy`              | id     | The user who made it.                                                                          |
| `data`                   | object | Depends on `type`; **checked with the shared rules before anything is stored** (below).        |
| `createdAt`, `updatedAt` | date   | Automatic.                                                                                     |

Indexes: **unique** `{ boardId, id }` (find or change one element, no duplicates), `{ boardId, z, id }`
(everything on a board in drawing order). Elements are sent to clients as `{ id, type, z, rev, data }`.

### What `data` holds

All positions are in board units, within ±50 000. Colours are `#RRGGBB`.

| Type     | Fields                                                                                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stroke` | `x`, `y` (start), `points` (`[x0, y0, x1, y1, …]` from the start, 2 to 10 000 numbers, up to 5 000 points), `color`, `width` (1 to 24), `opacity` (0.05 to 1)                                     |
| `shape`  | `kind` (`rect`, `ellipse`, `line`, `arrow`), `x`, `y`, `w`, `h` (rectangle and ellipse size), `x2`, `y2` (line and arrow end, from the start), `stroke`, `strokeWidth`, `fill` (colour or `null`) |
| `text`   | `x`, `y`, `text` (1 to 1000 characters), `fontSize` (8 to 96), `color`, `w` (wrap width 10 to 4000, or `null`)                                                                                    |
| `note`   | `x`, `y`, `w`, `h` (120 to 600), `text` (up to 1000 characters), `color` (one of 7 fixed colours), `fontSize`                                                                                     |

The rules live in [`shared/src/schemas/element.js`](../shared/src/schemas/element.js), imported by the
client (before drawing) and the server (before saving), so a hand-made request can never store something
the app could not have drawn.

## Limits (one place: `shared/src/constants.js`)

| Limit                                   | Value                                                   |
| --------------------------------------- | ------------------------------------------------------- |
| Elements per board                      | 20 000                                                  |
| Points per stroke                       | 5 000                                                   |
| Text length                             | 1 000 characters                                        |
| People per board                        | 50                                                      |
| Board name                              | 1 to 80 characters                                      |
| Display name                            | 2 to 40 characters                                      |
| Password                                | 8 to 128 characters, at least one letter and one number |
| Undo steps (per person, in the browser) | 100                                                     |

## Deleting things

Deleting a board removes its elements, invites and memberships. Deleting an account is not offered.
Refresh tokens remove themselves when they expire. The demo seed (`npm run seed`) can be run again at any
time: it removes only its three demo accounts and their board before creating them again.
