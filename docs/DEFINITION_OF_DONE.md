# Definition of Done

Every change (and every module) is "done" only when all of these are true. There is no pull request
template yet (no Git hosting, PRD C-2), so copy this list into the notes of a module or change and
tick it. It is PRD section 17.5.

- [ ] **It does what the rule IDs say**, and the edge cases listed in the module spec are handled.
- [ ] **Tests were added** (unit and/or integration), and `npm run check` is green: lint, formatting
      and all tests. If it touches a user-visible flow, an end-to-end test covers it (`npm run test:e2e`).
- [ ] **The server decides.** Any new endpoint or socket event checks login and role on the server,
      never only in the interface, and has a test that a stranger and a viewer are refused.
- [ ] **It works with two browser windows** if it touches shared state (what one person does is seen
      by the other, and survives a reload).
- [ ] **Keyboard and labels.** New interface can be reached and used with the keyboard, has a name for
      screen readers, and shows feedback (loading, success, error) for the action.
- [ ] **Docs are updated**: README status, `docs/CODE_GUIDE.md`, and the PRD status block with an
      honest "not verified" list.
- [ ] **No secrets, no leftover `console.log`, no dead code.** `npm run scan:secrets` is clean.
- [ ] **Test data is cleaned up.** Throwaway accounts (`@example.test`) are removed; nobody else's data
      is touched.
