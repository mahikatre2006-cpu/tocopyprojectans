# REST API

Base URL in development: `http://localhost:4000/api`. Live drawing uses Socket.IO instead, see
[`REALTIME_EVENTS.md`](REALTIME_EVENTS.md). A test (`server/test/docs.test.js`) fails if a route exists in
the code but not on this page. The examples below are real responses recorded from the running server
(ids and dates will differ).

## Conventions

- **JSON** in and out. Send `Content-Type: application/json`.
- **Login:** `Authorization: Bearer <accessToken>` on every route except the public ones. The access
  token lives 15 minutes. A second, long-lived **refresh token** travels only in an `httpOnly` cookie
  (`boardly_rt`, `SameSite=Strict`, path `/api/auth`, 7 days) and is used by `POST /api/auth/refresh`.
- **Errors** always look the same, with a `code` for programs and a `message` for people:

  ```json
  {
    "error": {
      "code": "FORBIDDEN",
      "message": "You do not have permission to do that.",
      "details": []
    }
  }
  ```

  `details` is filled for validation errors with one `{ path, message }` per bad field.

- **Strangers get 404, not 403**, for a board they are not a member of, so nobody can tell which boards
  exist. A member who lacks the role gets 403.
- **Unknown fields** in a request body are ignored (they are never stored).
- **Rate limits** (per IP, or per user where noted), answered with `429 RATE_LIMITED`:
  login/register 10 per 15 min per IP and e-mail, and 50 per 15 min per IP; refresh 60 per 15 min;
  everything else 300 per minute; new boards 30 per hour per user; invite previews and joins 20 per
  10 minutes per user.

## Roles

| Role     | May                                                                   |
| -------- | --------------------------------------------------------------------- |
| `owner`  | Everything: rename, delete, invite, change roles, remove people, draw |
| `editor` | Draw and edit on the board; see who is on it; leave                   |
| `viewer` | Look at the board and the people list; leave                          |

## Error codes

| HTTP | `code`                | When                                                                  |
| ---- | --------------------- | --------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`    | The body or query is not valid (see `details`)                        |
| 400  | `OWNER_CANNOT_LEAVE`  | The owner tried to leave; delete the board instead                    |
| 400  | `CANNOT_MODIFY_OWNER` | Tried to change or remove the owner's role                            |
| 401  | `UNAUTHENTICATED`     | No token, or a token that is not valid                                |
| 401  | `TOKEN_EXPIRED`       | The access token has expired: refresh it                              |
| 401  | `INVALID_CREDENTIALS` | Wrong e-mail or password (the same answer for both)                   |
| 401  | `REFRESH_INVALID`     | The refresh cookie is missing, wrong or expired: log in again         |
| 401  | `REFRESH_REUSED`      | An old refresh token was used again: the whole login session is ended |
| 403  | `FORBIDDEN`           | Signed in and a member, but the role is not enough                    |
| 404  | `NOT_FOUND`           | No such board / member / invite, or a board you are not on            |
| 404  | `INVITE_INVALID`      | The invite link or room code does not exist                           |
| 409  | `EMAIL_TAKEN`         | An account with this e-mail already exists                            |
| 410  | `INVITE_EXPIRED`      | The invite has expired                                                |
| 410  | `INVITE_REVOKED`      | The owner turned the invite off                                       |
| 410  | `INVITE_EXHAUSTED`    | The invite has been used as many times as allowed                     |
| 413  | `PAYLOAD_TOO_LARGE`   | The request body is too large                                         |
| 422  | `BOARD_FULL`          | 50 people are already members of the board                            |
| 429  | `RATE_LIMITED`        | Too many requests                                                     |
| 500  | `INTERNAL`            | Something went wrong on the server (it is logged)                     |
| 503  | `DB_UNAVAILABLE`      | The server cannot reach the database right now                        |

## Health

### GET /api/health

Public. For uptime checks.

```json
{ "status": "ok", "db": "up", "uptime": 2 }
```

`db` is `"up"` or `"down"`; `uptime` is seconds.

## Accounts and sessions

### POST /api/auth/register

Public. Creates an account and signs it in. Body: `email`, `password` (8 to 128 characters with a letter
and a number), `displayName` (2 to 40 characters). Sets the refresh cookie.

```json
{
  "user": {
    "id": "6adccdc592ee373af572be8f",
    "email": "alice@example.com",
    "displayName": "Alice Example",
    "createdAt": "2026-10-24T15:24:53.502Z"
  },
  "accessToken": "<jwt>"
}
```

`201`. Errors: `400 VALIDATION_ERROR`, `409 EMAIL_TAKEN`. A bad request looks like:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request.",
    "details": [
      { "path": "email", "message": "Enter a valid email address." },
      { "path": "password", "message": "Password must be at least 8 characters." },
      { "path": "displayName", "message": "Display name must be at least 2 characters." }
    ]
  }
}
```

### POST /api/auth/login

Public. Body: `email`, `password`. Same response as register (`200`) and sets the refresh cookie. A wrong
e-mail and a wrong password give the same `401 INVALID_CREDENTIALS`.

### POST /api/auth/refresh

Public, uses the refresh cookie (the `Origin` header must be an allowed one). Rotates the refresh token
and returns a new access token (`200`, same shape as login). `401 REFRESH_INVALID` or `REFRESH_REUSED`
clears the cookie.

### POST /api/auth/logout

Public (cookie based, and it still works after the access token has expired). Ends the session and clears
the cookie. `204`, no body.

### GET /api/users/me

Signed in. Returns `{ "user": { id, email, displayName, createdAt } }`.

### PATCH /api/users/me

Signed in. Body: `displayName` and/or `newPassword` with `currentPassword`. Returns the user and a new
access token like login does (`200`). Errors: `400 VALIDATION_ERROR` (including a wrong current password).

## Boards

A board as returned by the board routes (`role` is **your** role on it):

```json
{
  "id": "6adccdc592ee373af572be94",
  "name": "Team planning",
  "ownerId": "6adccdc592ee373af572be8f",
  "role": "owner",
  "createdAt": "2026-10-24T15:24:53.837Z",
  "updatedAt": "2026-10-24T15:24:53.837Z",
  "lastActivityAt": "2026-10-24T15:24:53.837Z"
}
```

### GET /api/boards

Signed in. Your dashboard: boards you own or joined, most recently opened first. Query: `filter` (`all`,
`owned`, `joined`; default `all`), `q` (part of a name), `limit` (1 to 50, default 20), `cursor` (the
`nextCursor` of the previous page).

```json
{
  "items": [
    {
      "id": "6adccdc592ee373af572be94",
      "name": "Team planning",
      "role": "owner",
      "ownerName": "Alice E.",
      "memberCount": 1,
      "lastActivityAt": "2026-10-24T15:24:53.837Z",
      "lastOpenedAt": "2026-10-24T15:24:53.847Z"
    }
  ],
  "nextCursor": null
}
```

### POST /api/boards

Signed in. Body: `name` (1 to 80 characters, optional: "Untitled board"). Creates the board and makes
you its owner. `201 { "board": { ... } }`. At most 30 new boards per hour per user.

### GET /api/boards/:boardId

Any member. `200 { "board": { ... } }`. A stranger gets `404 NOT_FOUND`.

### PATCH /api/boards/:boardId

Owner. Body: `name`. `200 { "board": { ... } }`; everyone who has the board open sees the new name at
once. A viewer or editor gets `403 FORBIDDEN`:

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have permission to do that.",
    "details": []
  }
}
```

### DELETE /api/boards/:boardId

Owner. Deletes the board with everything on it, its members and its invites. `204`. People who have it
open are told and taken out.

### POST /api/boards/:boardId/leave

Any member except the owner. Removes you from the board. `204`. The owner gets
`400 OWNER_CANNOT_LEAVE` ("The owner cannot leave a board. Delete the board instead.").

## Members

### GET /api/boards/:boardId/members

Any member. The owner first.

```json
{
  "members": [
    { "userId": "6adccdc592ee373af572be8f", "displayName": "Alice E.", "role": "owner" },
    { "userId": "6adccdc592ee373af572be91", "displayName": "Bob Example", "role": "editor" }
  ]
}
```

### PATCH /api/boards/:boardId/members/:userId

Owner. Body: `role` (`editor` or `viewer`). `200 { "member": { userId, displayName, role } }`. The person's
tools change at once if they have the board open. `400 CANNOT_MODIFY_OWNER` for the owner, `404 NOT_FOUND`
for someone who is not a member.

### DELETE /api/boards/:boardId/members/:userId

Owner. Removes a person from the board. `204`. They are taken out of the live session at once. (If the
invite they used is still active they could join again with it: revoke it too.)

## Invites

An invite as the owner sees it. `link` is what you send to people; `code` is the same secret to type in.

```json
{
  "id": "6adccdc592ee373af572be96",
  "code": "WGJWP2TWRL",
  "link": "http://localhost:5173/join/WGJWP2TWRL",
  "role": "editor",
  "status": "active",
  "expiresAt": "2026-10-31T15:24:53.968Z",
  "maxUses": 5,
  "useCount": 0,
  "createdAt": "2026-10-24T15:24:53.970Z"
}
```

`status` is `active`, `expired`, `revoked` or `exhausted`. Codes are 10 characters from an alphabet
without `0 O 1 I`; they can be typed with a dash (`WGJWP-2TWRL`).

### POST /api/boards/:boardId/invites

Owner. Body: `role` (`editor` or `viewer`, never `owner`), `expiresInDays` (`1`, `7`, `30` or `null` for
never; default 7), `maxUses` (1 to 1000, or `null` for unlimited; default `null`).
`201 { "invite": { ... } }`.

### GET /api/boards/:boardId/invites

Owner. `200 { "invites": [ ... ] }`, newest first.

### DELETE /api/boards/:boardId/invites/:inviteId

Owner. Turns the invite off. `204`. People who already joined keep their access.

### GET /api/invites/:code

Signed in. What the invite offers, before joining. Rate limited per user.

```json
{
  "boardName": "Team planning 2026",
  "ownerName": "Alice E.",
  "role": "editor",
  "alreadyMember": false,
  "currentRole": null,
  "boardId": null
}
```

(`boardId` and `currentRole` are only filled in when you are already a member.) Errors: `404 INVITE_INVALID`,
`410 INVITE_EXPIRED`, `410 INVITE_REVOKED`, `410 INVITE_EXHAUSTED`.

### POST /api/invites/:code/join

Signed in. Joins the board with the invite's role. A person who is already a member keeps the higher of the two
roles (only an upgrade counts as a use). `200`:

```json
{ "boardId": "6adccdc592ee373af572be94", "role": "editor" }
```

Errors as for the preview, plus `422 BOARD_FULL`.

### POST /api/join

Signed in. The same as the route above, for a room code someone typed. Body: `{ "code": "WGJWP-2TWRL" }`
(dashes and spaces are ignored). `404 INVITE_INVALID` for a code that does not exist:

```json
{
  "error": { "code": "INVITE_INVALID", "message": "This invite link is not valid.", "details": [] }
}
```
