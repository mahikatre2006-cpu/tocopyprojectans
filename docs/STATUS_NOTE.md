# Status note

One page: what is done, what is not, and what is at risk. Written 2026-10-24, after modules M0 to M16.
(The "commit distribution by member" table the PRD mentions is not included: there is no Git history yet,
PRD constraint C-2.)

## Requirements

| Requirement                              | State           | Evidence                                                                                                                                                            |
| ---------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-01 create a board, be its owner       | Done            | AC-07 passes in a real browser                                                                                                                                      |
| FR-02 join by link or room code          | Done            | AC-01                                                                                                                                                               |
| FR-03 editor / view-only, changed live   | Done            | AC-06, AC-15                                                                                                                                                        |
| FR-04 pen, shapes, text, colour, eraser  | Done            | AC-08                                                                                                                                                               |
| FR-05 live sync of drawing               | Done            | AC-02, AC-14                                                                                                                                                        |
| FR-06 sticky notes                       | Done            | AC-03                                                                                                                                                               |
| FR-07 cursors with names                 | Done            | AC-04                                                                                                                                                               |
| FR-08 save and restore                   | Done            | AC-05                                                                                                                                                               |
| FR-09 undo / redo                        | Done            | AC-09                                                                                                                                                               |
| FR-10 board list                         | Done            | AC-10                                                                                                                                                               |
| FR-11 PNG export                         | Done            | AC-11 (valid image; pixels not inspected)                                                                                                                           |
| NFR-01 performance                       | **Partly met**  | Live cursor/stroke delay meets the target; the delay of **saved** changes misses it (p95 about 320 ms for 20 people on one board, target 150 ms). `docs/TESTING.md` |
| NFR-02 scalability                       | **Partly met**  | Indexes verified; 100 boards at the edge of one process; opening a 5 000 element board 3 to 6 s against a 3 s target                                                |
| NFR-03 security                          | Done            | Route audit, socket abuse tests, secret scan, 0 audit findings (AC-12)                                                                                              |
| NFR-04 reliability                       | Done            | Network drop, slow network and server kill: nothing lost or doubled (AC-13, AC-14)                                                                                  |
| NFR-05 usability                         | **Open**        | Feedback states built; the 3-person usability test is not done                                                                                                      |
| NFR-06 compatibility                     | **Open**        | Chrome tested; Safari, Firefox, iPad and Android passes not done                                                                                                    |
| NFR-07 accessibility                     | Mostly done     | axe finds nothing on the audited pages; keyboard walkthrough done; Lighthouse and a contrast audit are not                                                          |
| NFR-08 maintainability                   | Done            | Lint, formatting, 1 000+ automated tests, documentation checked by tests                                                                                            |
| C-4 / C-5 design system and landing page | **Not started** | Module M17, deliberately last; the interface is plain until then                                                                                                    |

## What is in progress or blocked

- **M17 (design system and landing page)** waits for the final design reference; every screen will be
  restyled then. It also carries the leftovers of the interface work: menu, tabs, tooltip, avatar and badge
  components, a contrast audit and the usability test.
- **The manual test pass** (tablet, Safari and Firefox, real phone network) is written in
  `docs/TESTING.md` but has not been carried out by a person.
- **Performance targets that were missed** are explained in `docs/TESTING.md` with their causes. The main
  one is database write latency on the free Atlas tier; hosting the server near the database would be the
  first thing to try.

## Risks

| Risk                                              | Mitigation                                                        |
| ------------------------------------------------- | ----------------------------------------------------------------- |
| Atlas free cluster pauses before a demo           | Resume it first; the demo script starts with this check           |
| Live demo on a slow network                       | The app reconnects and resends; practise the "network loss" step  |
| Numbers measured on one laptop only               | State that in any presentation; repeat on the hosting environment |
| Only Chrome is covered by automated browser tests | Do the manual browser pass before the final demo                  |
| Design change in M17 touches every screen         | Axe and end-to-end tests (`npm run test:all`) catch regressions   |
