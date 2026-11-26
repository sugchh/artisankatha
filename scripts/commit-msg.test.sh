#!/bin/sh
# npm run test:scripts: proves the commit-msg hook takes the skill's
# `<type>: <short description>` with its six types, and git's own merge,
# revert and autosquash subjects, and refuses every other subject (ADR 0012).
# Each case writes a message file as git hands it to the hook, comment lines
# included when an editor wrote it.
set -eu
hook="$(cd "$(dirname "$0")/.." && pwd)/.githooks/commit-msg"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

status=0
fail() {
  echo "commit-msg.test: $1" >&2
  status=1
}

# Runs the hook on a message file holding the given lines; its exit status is
# the hook's.
run_hook() {
  printf '%s\n' "$@" >"$tmp/COMMIT_EDITMSG"
  sh "$hook" "$tmp/COMMIT_EDITMSG" >/dev/null 2>&1
}
takes() { run_hook "$@" || fail "the hook refused: $*"; }
refuses() { ! run_hook "$@" || fail "the hook took: $*"; }

takes "feat: add email validation to registration endpoint"
takes "fix: the bag keeps its count after a reload"
takes "refactor: extract validation logic to shared utility"
takes "test: cover the hold's countdown"
takes "docs: the runbook's release steps"
takes "chore: update deps"
takes "feat: a body" "" "Why it changed." "" "Co-Authored-By: someone <x@example.com>"
takes "Merge branch 'main' into feature/git-workflow"
takes "Merge remote-tracking branch 'origin/main' into fix/x"
takes 'Revert "feat: a post'"'"'s More posts"'
takes "fixup! feat: a post's More posts"
takes "squash! fix: the bag"
takes "amend! fix: the bag"
# An editor's message: git's comment lines and blank lines around the subject.
takes "" "# Please enter the commit message for your changes." "fix: the hold counts down" "# On branch fix/x"

refuses "Add the changelog"
refuses "update auth.ts"
refuses "fix"
refuses "misc"
refuses "feat(blog): a post's More posts"
refuses "perf: a faster catalogue read"
refuses "ci: tag each release"
refuses "style: format"
refuses "build: bump next"
refuses "feat!: the catalogue route answers a page at a time"
refuses "test, docs: the Admin journey"
refuses "feature: a post"
refuses "Feat: a post"
refuses "feat a post"
refuses "feat:a post"
refuses "feat: "
refuses "feat:"
refuses ""
refuses "# Please enter the commit message for your changes." ""

[ "$status" -eq 0 ] && echo "commit-msg.test: the skill's six types and git's own merge, revert and autosquash subjects pass; every other subject is refused"
exit "$status"
