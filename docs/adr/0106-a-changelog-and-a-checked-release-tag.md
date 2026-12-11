---
status: accepted
---

# A changelog in Keep a Changelog's form, and a release tag checked before it leaves the Mac

Until lesson 100 a release was a tag made by hand, and `v0.1.0`'s notes were GitHub's list of pull requests. Nothing listed what a release changed for a shopper or the operator, and nothing refused a tag that named no release. Lesson 100 brings the old store's release rules (its ADR-309 and ADR-314) and fixes Issue 64.

- `CHANGELOG.md` at the root, in Keep a Changelog's form: `## [Unreleased]` first, then `## [x.y.z] - YYYY-MM-DD` for each release, newest first, each with its sections in the order Added, Changed, Fixed, Deprecated, Removed, Security.
- A pull request whose change a shopper or the operator notices adds its lines under `[Unreleased]` in that pull request. A change to tests, code structure or documents alone adds none.
- No merge driver for the file. The old store merged it with git's `union` driver, which keeps both sides of a conflict with no marker: after a release is cut on `main`, a branch's new line can land under the released version, and `check` reads only the file's form, so nothing would say so. A conflict on `CHANGELOG.md` shows instead, and whoever merges resolves it by hand. One branch at a time makes it rare.
- `scripts/changelog.mjs` is the old store's script, unchanged but for its ADR number. `check` refuses a file out of the form, `next` names the next version from `[Unreleased]`'s entries, `cut` moves them under the version and today's date in IST, and `notes` prints a release's entries for its tag.
- A release is a pull request that cuts the changelog (`chore: release x.y.z`), then an annotated tag `vMAJOR.MINOR.PATCH` on that commit of `main`, with the version's notes as its message: `node scripts/changelog.mjs notes 0.2.0 | git tag -a v0.2.0 --cleanup=whitespace -F -`. git's default cleanup drops every line that starts with `#`, the notes' `###` headings among them, so the tag keeps them with `--cleanup=whitespace`, as the old store's runbook does. Every `package.json` stays at 0.0.0, so the tag is the only place that holds the version.
- `scripts/check-release-tag.sh` refuses a tag the repository doesn't hold, a lightweight tag, a name off `vMAJOR.MINOR.PATCH`, a commit whose changelog is out of form or has no section for the version, and a commit that `main` on GitHub doesn't contain. The pre-push hook runs it for every `v*` tag pushed and never runs `check:clean` for a tag.
- The old check's last condition, a commit status `release-preflight` set by the release preflight, comes with the release workflow (slice 83), since nothing sets that status yet. So does the old check's `::error::` line for GitHub's run page.

## Versions before the store goes live

- The store stays below 1.0.0 until it serves real shoppers. Semantic Versioning says anything may change in 0.y.z, and no shopper or operator relies on the store yet, so no entry starts with `Breaking:` before then. Going live is release 1.0.0.
- The old script names 1.0.0 for a file's first release. Release 0.1.0 was written into the file from round 1's pull requests when 0.2.0 was cut, so the script finds 0.1.0 under `[Unreleased]` and names 0.2.0 for round 2's Added and Changed entries. The script and its test stay the old store's.
- Each release also gets a GitHub release made from its tag (`gh release create --notes-from-tag`), marked as a pre-release while the version is below 1.0.0. The old store rejected a GitHub release as a second place for the same notes. Here the notes are read from the tag, so the tag stays their one source.

## Tests

- `scripts/changelog.test.mjs`: the old file, unchanged but for its first comment. It holds the script to the form, the next version, the cut, the notes and the repository's own `CHANGELOG.md`. `npm test` runs it, and `turbo.json` lists `CHANGELOG.md` among the root test's inputs, so a change to the file runs it again.
- `scripts/check-release-tag.test.sh`: the old file. Its four cases for the release preflight and for a refusal on GitHub's runner wait for slice 83 inside `if false; then # slice 83:` blocks, the shell form of ADR 0013.
- `scripts/pre-push.test.sh`: the three old cases for a `v*` tag now run. The two that push a real tag through the hook test the release preflight, so they still wait for slice 83. `check-skips` reads JavaScript tests only, so `CONSTRAINTS.md` counts the six shell cases that wait by hand, one more than the five before.

## Considered options

- Release notes from GitHub's generated list of pull requests, as `v0.1.0` had. Rejected: a pull request's title is written for a reviewer, and a release's notes are written for the operator and the shoppers.
- A changelog written from the commits by a tool such as release-please. Rejected: a dependency, and a commit subject is written for the history, which lesson 23's hook checks, and not for a shopper.
- Start the file at 0.2.0 and change the script's first version from 1.0.0. Rejected: it changes an old test, and writing 0.1.0 down keeps both the script and the test the old store's.
- The release preflight's condition now. Rejected: nothing sets the status, so every tag would be refused until slice 83.
