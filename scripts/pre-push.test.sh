#!/bin/sh
# npm run test:scripts: proves the pre-push hook refuses a push that updates
# or deletes main, master or develop, however the push was written (ADR 0013),
# and a push that holds a v* tag, pushed or deleted, since merging the release
# pull request makes a release's tag on GitHub (ADR 0153). Either refuses the
# whole push before anything runs. Every other branch and tag goes with no
# check (ADR 0152). Each case feeds the hook the lines git writes to its stdin,
# from a directory standing for the repository's root; a stub npm on PATH and
# a stub tag check in that directory's scripts/ record any call, so a check
# the hook runs shows up. The last cases push with git itself, to a bare
# repository standing for GitHub.
set -eu
# The fixture's own git commands must not follow an inherited GIT_DIR.
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars)
unset GITHUB_ACTIONS
scripts="$(cd "$(dirname "$0")" && pwd)"
hook="$(dirname "$scripts")/.githooks/pre-push"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

mkdir "$tmp/bin" "$tmp/root" "$tmp/root/scripts"
cat >"$tmp/bin/npm" <<EOF
#!/bin/sh
echo "\$*" >>"$tmp/calls"
EOF
chmod +x "$tmp/bin/npm"
# Takes every tag, so a hook that ran it would let the tag through.
cat >"$tmp/root/scripts/check-release-tag.sh" <<EOF
echo "check-release-tag \$*" >>"$tmp/calls"
EOF

sha=1111111111111111111111111111111111111111
tag=2222222222222222222222222222222222222222
zero=0000000000000000000000000000000000000000
status=0
fail() {
  echo "pre-push.test: $1" >&2
  status=1
}

# Runs the hook on the given ref lines; its exit status is the hook's.
run_hook() {
  rm -f "$tmp/calls"
  printf '%s\n' "$@" | (cd "$tmp/root" && PATH="$tmp/bin:$PATH" sh "$hook" >/dev/null 2>&1)
}
calls() { cat "$tmp/calls" 2>/dev/null || true; }
# Fails unless the hook refuses the given ref lines without running a check.
refuses() {
  if run_hook "$@"; then
    fail "the hook let through: $*"
  fi
  [ -z "$(calls)" ] || fail "the hook ran a check before refusing: $*"
}

refuses "refs/heads/feature/x $sha refs/heads/main $zero"
refuses "refs/heads/main $sha refs/heads/main $sha"
refuses "refs/heads/feature/x $sha refs/heads/master $sha"
refuses "refs/heads/feature/x $sha refs/heads/develop $zero"
refuses "(delete) $zero refs/heads/main $sha"
refuses "(delete) $zero refs/heads/develop $sha"
# A protected ref anywhere in the push refuses the whole push.
refuses "refs/heads/feature/x $sha refs/heads/feature/x $zero" "HEAD $sha refs/heads/main $sha"

# A branch named after a protected one is an ordinary branch, and goes with
# no check (ADR 0152).
run_hook "refs/heads/fix/main-menu $sha refs/heads/fix/main-menu $zero" ||
  fail "the hook refused an ordinary branch whose name contains main"
[ -z "$(calls)" ] ||
  fail "the hook ran '$(calls)'; a branch push must run no check"

# Two branches and a deletion in one push: all go, with no check.
other=3333333333333333333333333333333333333333
run_hook "refs/heads/a $sha refs/heads/a $zero" "refs/heads/b $other refs/heads/b $zero" \
  "(delete) $zero refs/heads/c $sha" || fail "the hook refused two branches and a deletion"
[ -z "$(calls)" ] ||
  fail "the hook ran '$(calls)'; a push of branches must run no check"

# A v* tag is a release, and merging its release pull request makes it on
# GitHub: the hook refuses it before anything runs (ADR 0153).
refuses "refs/tags/v1.0.0 $tag refs/tags/v1.0.0 $zero"

# A v* tag refuses the whole push, the branch with it.
refuses "refs/heads/feature/x $sha refs/heads/feature/x $zero" "refs/tags/v1.0.1 $tag refs/tags/v1.0.1 $zero"

# The same when the tag comes before the branch's head.
refuses "refs/tags/v1.0.0 $tag refs/tags/v1.0.0 $zero" "refs/heads/feature/x $sha refs/heads/feature/x $zero"

# Deleting a v* tag is refused too: GitHub keeps a release's tag. A tag
# outside v* starts no release, and goes with no check, pushed or deleted.
refuses "(delete) $zero refs/tags/v1.0.1 $tag"
run_hook "refs/tags/scratch $tag refs/tags/scratch $zero" || fail "the hook refused a tag outside v*"
run_hook "(delete) $zero refs/tags/scratch $tag" || fail "the hook refused deleting a tag outside v*"
[ -z "$(calls)" ] || fail "the hook ran '$(calls)' for a tag outside v*"

# git itself pushes, to a bare repository standing for GitHub, through the
# hook as core.hooksPath. The repository's main holds a release pull
# request's merge, tagged v1.0.0, and its scripts/ the stub tag check.
GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
repo="$tmp/repo"
github="$tmp/github.git"
git -c init.defaultBranch=main init -q "$repo"
git init -q --bare "$github"
mkdir "$repo/scripts"
cp "$tmp/root/scripts/check-release-tag.sh" "$repo/scripts/"
printf '# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-10-29\n\n### Added\n\n- The store.\n' >"$repo/CHANGELOG.md"
git -C "$repo" add CHANGELOG.md scripts
git -C "$repo" commit -q -m "chore: release 1.0.0"
git -C "$repo" tag -a -m "Release 1.0.0" v1.0.0
git -C "$repo" remote add origin "$github"
git -C "$repo" push -q origin main
# Pushes or deletes with the hook; its exit status is git's.
push() {
  rm -f "$tmp/calls"
  (cd "$repo" && PATH="$tmp/bin:$PATH" git -c core.hooksPath="$(dirname "$hook")" push origin "$@" >"$tmp/out" 2>&1)
}
on_github() { git -C "$github" rev-parse -q --verify "refs/tags/$1" >/dev/null; }

# A release tag pushed from the Mac is refused, with the way a release's tag
# is made, and GitHub gets no tag.
push v1.0.0 && fail "git pushed a release tag through the hook"
grep -qF "the tag v1.0.0 is refused, pushed or deleted; merging the release pull request makes a release's tag, on GitHub" "$tmp/out" ||
  fail "the hook's refusal of a release tag does not say how a release's tag is made: $(cat "$tmp/out")"
on_github v1.0.0 && fail "GitHub got the release tag the hook refused"
[ -z "$(calls)" ] || fail "the hook ran '$(calls)' for a release tag"

# A release tag GitHub made can't be deleted from the Mac.
git -C "$repo" push -q origin v1.0.0
push --delete v1.0.0 && fail "git deleted a release tag through the hook"
grep -qF "the tag v1.0.0 is refused, pushed or deleted" "$tmp/out" ||
  fail "the hook's refusal of a deletion does not name the tag: $(cat "$tmp/out")"
on_github v1.0.0 || fail "the release tag left GitHub through the hook"
[ -z "$(calls)" ] || fail "the hook ran '$(calls)' for a release tag's deletion"

[ "$status" -eq 0 ] && echo "pre-push.test: main, master and develop are refused before any check, v* tags are refused, pushed or deleted, before anything runs, and every other branch and tag goes with no check"
exit "$status"
