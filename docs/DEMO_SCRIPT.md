# Demo script

Two scripts: a **3 to 5 minute mid-point video** and a **live multi-user demo**. Both start from the same
prepared data, so they can be repeated exactly.

## Before you start (5 minutes, once)

1. **Resume the Atlas cluster** if it is paused (free clusters pause after a few days; `/api/health` shows
   `"db": "down"`).
2. Start the app: `npm run dev` (server on 4000, client on 5173).
3. Load the demo data: `npm run seed`. It prints three accounts that share one password, the demo board
   address, and an editor link and a viewer link that never expire. Run it again whenever you want the
   board back exactly as it was.

   | Account                   | Role on the demo board |
   | ------------------------- | ---------------------- |
   | `demo.alice@example.test` | owner                  |
   | `demo.bob@example.test`   | editor                 |
   | `demo.cara@example.test`  | viewer                 |

   (password printed by the seed: `Demo-board-123`)

4. Open **two browser windows side by side**. Use a private window or a second browser profile for the second
   person, because both people need their own login. Zoom the browser to 110 to 125 % so it reads on video.
5. Close other tabs and notifications. Do one dry run.

## Mid-point video (3 to 5 minutes, screen recording, not slides)

Shows FR-01, 02, 04, 05 (and 06, 08). You need **no seed data** for this one: start from a clean account so
the viewer sees the whole story. Use two new accounts (register them on screen) or `demo.alice` and
`demo.bob` if you prefer to skip registration.

| Time | What you do                                                                                                   | What to say                            | Requirement |
| ---- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ----------- |
| 0:00 | Window A: register "Alice". Window B: register "Bob".                                                         | Two people, two browsers, side by side | FR-01       |
| 0:30 | A: **New board**, name it, **Create board**. Point at "Your role: Owner" and the Share button.                | The creator owns the board             | FR-01       |
| 1:00 | A: **Share** → role _Editor_ → **Create invite**. Copy the link, paste it in B's address bar, **Join board**. | Joining through a link, with a role    | FR-02       |
| 1:45 | A and B each draw: pen, a rectangle, an ellipse, text, change the colour, use the eraser.                     | The tools                              | FR-04       |
| 2:30 | A draws a stroke; B's screen shows it appear. B draws back.                                                   | Live: no refresh, both directions      | FR-05       |
| 3:15 | Reload B's page: everything is still there.                                                                   | The board is saved                     | FR-08       |
| 3:45 | One sentence on what is next (testing and documentation).                                                     | Where the project is going             | -           |

## Final live demo (about 8 minutes, three people)

Start with `npm run seed`, then open **Alice** in window A (the demo board is already on the screen, press
**Fit** to see all of it). Window B will be Bob, window C will be Cara, a viewer.

1. **The board is ready (Alice).** "This is a board with sticky notes, shapes, text and a hand-drawn line."
   Press **Outline** to show the list of everything on it (it is also how a screen reader sees the board).
2. **Invite (Alice).** **Share** → create an _Editor_ link and a _Viewer_ link (or use the two the seed
   printed). Show the People tab and the role picker. FR-02.
3. **Three people join.** Bob opens the editor link, Cara opens the viewer link (each in their own window,
   signed in as that person). Show the avatars and **the colours**. FR-03.
4. **Simultaneous drawing (Alice and Bob).** Both draw at the same time; each sees the other's line grow
   while it is being drawn. FR-05.
5. **A sticky note.** Alice presses **Note**, clicks, types a sentence, then drags the note somewhere else; it
   moves in Bob's window too. FR-06.
6. **Cursors with names.** Move the mouse on A: Bob and Cara see "Alice Demo" with their own colour. FR-07.
7. **The viewer cannot draw (Cara).** Show the disabled tools and try to drag on the board: nothing happens,
   nothing changes for anyone. FR-03.
8. **Change a role live (Alice).** In **People**, click _Make editor_ for Cara: her tools switch on with no
   reload. Click _Make viewer_ to switch them off again. FR-03.
9. **Undo and redo (Bob).** Draw three strokes, press **Undo** twice and **Redo** once. Only Bob's own work is
   affected. FR-09.
10. **Refresh.** Reload Bob's browser: the board comes back as it was. FR-08.
11. **Network loss.** Stop the server for a few seconds (or turn the network off in the browser's tools):
    the banner says _Reconnecting_, drawing continues locally; bring it back and everything is saved once, with
    nothing doubled.
12. **Export.** **Export PNG**: open the downloaded picture. FR-11.

## If something goes wrong

| What you see                                       | Do this                                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `Cannot reach the server` / `db: down`             | Resume the Atlas cluster; check the IP allow-list; restart `npm run dev`               |
| The demo board is messy from an earlier run        | `npm run seed` again (it resets only the three demo accounts and their board)          |
| The editor or viewer link says it is not valid     | Run `npm run seed` again: it prints fresh links                                        |
| The second window is signed in as the first person | Use a private window or another browser profile                                        |
| A drawing does not show on the other window        | Look at the banner: _Reconnecting_ means the connection dropped; it recovers by itself |
| You want a clean board for the video               | Create a new board instead of using the demo one                                       |
