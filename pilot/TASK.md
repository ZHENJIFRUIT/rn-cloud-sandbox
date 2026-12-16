# Task sandbox-001 (harmless acceptance task)

Add `countByRole()` to `src/roster.mjs`:

- It returns a plain object mapping each role to how many roster members have it,
  for example `{ gardener: 1, librarian: 1, mechanic: 1 }`.
- It must not change `ROSTER` or `byRole()`.
- Add tests in `test/roster.test.mjs` covering the counts and that the result is a fresh object
  each call (changing it must not affect the next call).

Done when tests pass on Linux CI and the Codex review on the PR finds no major issues.
