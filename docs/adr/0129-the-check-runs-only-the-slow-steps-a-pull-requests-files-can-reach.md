---
status: accepted
---

# The check runs only the slow steps a pull request's files can reach

Of pull request 277's 49 minutes (ADR 0128), the backend's tests took 11, the browser tests 17 and the speed budget 16. A pull request that changes only an ADR ran all three, and so did one that changes only a browser test, though no page is made from either.

The owner chose on 16 December 2026 that the check runs a slow step only when a changed file can reach it:

- A step called Scope runs `scripts/ci-scope.mjs` right after Node is set up. It lists the files that GitHub's merge of the pull request changes against `main`, with renames counted at both ends, and names one of three scopes: `docs`, `noPage` or `every`. It writes what the scope runs as two outputs, `tests` and `speed`.
- A pull request of docs alone, every file under `docs/` or a Markdown file at the root, in `.claude/` or in `.github/`, runs the audit, the install and `npm run check`, and skips the rest. `npm run check` stays, since Prettier checks the Markdown, a theme test reads `DESIGN.md` and the root tests read `CHANGELOG.md`. Markdown in `apps/` is a page's words, and Markdown elsewhere may be read by a build, so it runs what its place runs.
- A pull request whose files are all docs, browser tests, fakes, `scripts/` or `.claude/` skips the speed budget. `tests/e2e/stack/` is not among them: the speed budget starts its stack from there (`tests/lhci/stack.sh`).
- Any other file runs every step. The list names the safe places, so a file in a new place, the root `package.json`, `turbo.json` or `compose.yaml` runs every step. A step runs unless its output says `false`, so a missing output runs it too.
- The Scope step runs `main`'s copy of the script, taken with `git show HEAD^1:scripts/ci-scope.mjs`, before the audit, the install or any other code of the pull request runs. A pull request can't choose its own steps by changing the script, or by setting a variable for the steps after its own code. While `main` has no script, as on this pull request, the step writes no output, and every step runs.

Issue 278's item 1, a draft pull request that starts no check, was dropped: the owner chose on 16 December 2026 that every pull request starts its check as soon as it opens, a draft too.

The checkout fetches two commits, GitHub's merge commit and the `main` it merged into, so listing the files needs nothing from GitHub's API.

## Considered options

- A list of safe places, chosen. A wrong guess runs a step that could have been skipped.
- A list of places that run the speed budget, as Issue 278 first worded it: `apps/`, `packages/`, `tests/lhci/`, the lockfile, `.nvmrc` and the workflows. A change to the root `package.json`, `turbo.json`, `compose.yaml` or `tests/e2e/stack/` would have skipped it.
- `paths-ignore` on the workflow, as the old repo's `ci.yml` has. It skips the whole check, `npm run check` with it, and a docs-only pull request needs that check.
- An action that lists the changed files. That is one more dependency to pin and trust, for a `git diff`.

## Consequences

- A docs-only pull request's check ends after `npm run check`: about 2 minutes on the public repo's runner (pull request 280: install 27 s, `npm run check` 63 s), about 4.5 on a private one (pull request 277: 52 s and 3 min 20 s). One that changes only browser tests skips the speed budget's 12 to 16 minutes.
- The Scope step's log lists the files and names each step it skips.
- A pull request that changes the rules runs under `main`'s, and the new rules take effect from the next pull request. The new script's tests run in `npm run check` on its own pull request.
- The script stays one file that imports Node's own modules alone, since the check runs it from a folder of its own.
- A new place that no page is made from runs every step until it joins the list.
