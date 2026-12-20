---
status: accepted
---

# The pre-push hook refuses main and checks no branch

The owner chose on 21 December 2026 to push a branch without waiting for a check. This replaces ADR 0013's `npm run check:clean` on each branch pushed, which ADR 0142 kept.

- `.githooks/pre-push` still refuses the whole push when it updates or deletes `main`, `master` or `develop`, before it runs anything (ADR 0013).
- It still runs the release-tag check for each `v*` tag pushed (ADR 0106). That check never runs for a branch, and slice 83's waiting cases push a tag through it.
- Every other branch goes with no check. The check on GitHub reads its pull request, and a pull request merges only once that check passes (`CONSTRAINTS.md`).
- `npm run check:clean` stays, for the owner to run by hand: it runs the check from a fresh clone at a commit, `HEAD` by default.

## Tests

- `scripts/pre-push.test.sh`: the three cases that expected `check:clean` for a branch head now expect no call. The stub `npm` stays on the test's `PATH`, so a call to it fails them. The test keeps its number of cases.

## Considered options

- The hook as it was. Rejected by the owner: every push of a branch waited for `npm ci` and `npm run check` in a clone, and needed the Node of `.nvmrc` in the terminal.
- `npm run check` in the working folder. Faster with Turborepo's cache, but still a wait on each push, and a file that git ignores can make it pass.
- A ruleset on GitHub in place of the hook. The repo goes private again (ADR 0142), and GitHub Free has no ruleset for a private repo (ADR 0013).

## Consequences

- A push of a branch takes no time beyond git's own, on any Node.
- A branch that fails the check reaches GitHub, and its pull request shows the red check some minutes later. A file that git ignores on the Mac can make `npm run check` pass there and fail on GitHub. `npm run check:clean` before a push finds that first.
- The lines of ADR 0023 and ADR 0037 that say the hook runs the check no longer hold. The workflow runs it.
- `CONSTRAINTS.md`'s row for the hook reads "No push to `main`". Its count of the hooks' test cases doesn't change.
- No package is added.
