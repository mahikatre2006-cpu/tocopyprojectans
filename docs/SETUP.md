# Setup

## 1. Install

```bash
node --version   # >= 20.19
npm install      # installs client, server and shared workspaces
```

## 2. Environment files

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Since **M1** the server will not start until `MONGODB_URI`, `JWT_ACCESS_SECRET` and
`JWT_REFRESH_SECRET` are set in `server/.env` (step 3). `client/.env` needs no changes locally.

## 3. MongoDB Atlas (required since M1)

No Docker, no local MongoDB. The database is a free-tier **MongoDB Atlas** cluster.

1. Create a project and a free **M0** cluster at <https://cloud.mongodb.com>.
2. **Database Access** → add a database user (username + strong password).
3. **Network Access** → add your current IP address (or `0.0.0.0/0` for a throwaway dev cluster only).
4. **Connect → Drivers** → copy the `mongodb+srv://…` connection string and put the database name in the
   path, e.g. `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/boardly`.
5. Paste it into `server/.env` as `MONGODB_URI`.
6. Generate the two JWT secrets (run the command twice; they must differ) and put them in
   `server/.env` as `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

7. **Test database (optional but recommended).** Set `MONGODB_TEST_URI` in `server/.env` to the _same
   cluster and user_ but a different database name that contains `test`, e.g.
   `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/boardly_test`. `npm test` then also runs the
   database integration tests (they wipe users and tokens in that database, and refuse to run if the
   name does not contain "test"). Without it those tests are skipped and everything else still runs.

Collections and indexes (unique email, refresh-token hash, TTL expiry) are created automatically on
first connect. Atlas free-tier clusters pause after inactivity; if `/api/health` reports
`"db": "down"`, resume the cluster in the Atlas console.

## 4. Run

```bash
npm run dev
```

| URL                              | What                                     |
| -------------------------------- | ---------------------------------------- |
| http://localhost:5173            | React client                             |
| http://localhost:4000/api/health | Server health (`status`, `db`, `uptime`) |

## 5. Demo data (optional)

```bash
npm run seed
```

Creates three demo accounts (owner, editor, viewer) and a board that is already filled in, and prints the
board address, the password and two invite links that never expire. Run it again at any time to reset just
those accounts and their board. It uses the database in `MONGODB_URI` (your development database) and
refuses to run when `NODE_ENV=production`. The walk-through is in [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md).

## 6. Verify

```bash
npm run check       # lint + format check + all unit and integration tests
npm run test:e2e    # real-browser tests of every acceptance criterion (needs Chrome and MONGODB_TEST_URI)
```

`npm run test:e2e` starts its own server (port 4300) and client (port 5190) on the **test** database, so it
does not disturb `npm run dev`. More in [`TESTING.md`](TESTING.md).

## Troubleshooting

| Symptom                                        | Fix                                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `Invalid environment configuration` at startup | Read the listed variables; compare with `server/.env.example`                                          |
| Auth calls answer `503 DB_UNAVAILABLE`         | The server is up but not connected to Atlas yet — see `/api/health` and the server log                 |
| Integration tests are skipped                  | Set `MONGODB_TEST_URI` (database name must contain `test`) in `server/.env`                            |
| `Port 4000 is already in use`                  | Change `PORT` in `server/.env` (and `VITE_API_URL` / `VITE_SOCKET_URL` in `client/.env`)               |
| `/api/health` shows `"db": "down"`             | Atlas unreachable — check the URI, the DB user/password and the Network Access IP list                 |
| Client says "Server unreachable"               | Start the server (`npm run dev`) and check `VITE_API_URL`; browsers also need `CLIENT_ORIGIN` to match |
| Port 5173 in use                               | Stop the other Vite process (the client uses a strict port so CORS stays predictable)                  |
| `npm run test:e2e` cannot start a browser      | Install Google Chrome (the tests use the installed Chrome); make sure ports 4300 and 5190 are free     |
| `npm run test:e2e` says the database is wrong  | `MONGODB_TEST_URI` must be set and name a database that contains `test`                                |
| `npm run seed` answers "Invalid environment"   | Fill `MONGODB_URI` and the two JWT secrets in `server/.env` (steps 2 and 3)                            |
