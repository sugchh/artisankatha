#!/bin/sh
# npm run test:scripts: proves the pre-push hook refuses a push that updates
# or deletes main, master or develop before it checks anything, however the
# push was written, runs check:clean for every other branch head pushed
# (ADR 0013), and runs the release-tag check for every v* tag, never
# check:clean, stopping the push when the check refuses the tag (ADR 0106).
# Each case feeds the hook the lines git writes to its stdin, from a
# directory standing for the repository's root; a stub npm on PATH and a stub
# tag check in that directory's scripts/ record the hook's calls, so no check
# runs. The old cases that run the real tag check with the release preflight
# wait for slice 83, the release workflow: search for "slice 83:".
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
# Refuses the tags listed in $tmp/refused.
cat >"$tmp/root/scripts/check-release-tag.sh" <<EOF
echo "check-release-tag \$*" >>"$tmp/calls"
! grep -qx "\$1" "$tmp/refused" 2>/dev/null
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

# A branch named after a protected one is an ordinary branch.
run_hook "refs/heads/fix/main-menu $sha refs/heads/fix/main-menu $zero" ||
  fail "the hook refused an ordinary branch whose name contains main"
[ "$(calls)" = "run check:clean -- $sha" ] ||
  fail "the hook ran '$(calls)'; it must run check:clean on the pushed head"

# Two branches in one push: each head is checked. A deleted branch is not.
other=3333333333333333333333333333333333333333
run_hook "refs/heads/a $sha refs/heads/a $zero" "refs/heads/b $other refs/heads/b $zero" \
  "(delete) $zero refs/heads/c $sha" || fail "the hook refused two branches and a deletion"
[ "$(calls)" = "$(printf 'run check:clean -- %s\nrun check:clean -- %s' "$sha" "$other")" ] ||
  fail "the hook ran '$(calls)'; it must check both heads, and no deletion"

# A release tag runs the release-tag check on the object git pushes, and
# never check:clean (ADR 0106).
run_hook "refs/tags/v1.0.0 $tag refs/tags/v1.0.0 $zero" ||
  fail "the hook refused a release tag the check takes"
[ "$(calls)" = "check-release-tag v1.0.0 $tag" ] ||
  fail "the hook ran '$(calls)'; it must run the tag check alone on the pushed tag"

# A tag the check refuses stops the push, before any branch head's check.
echo v1.0.1 >"$tmp/refused"
if run_hook "refs/heads/feature/x $sha refs/heads/feature/x $zero" "refs/tags/v1.0.1 $tag refs/tags/v1.0.1 $zero"; then
  fail "the hook let through a tag the check refused"
fi
[ "$(calls)" = "check-release-tag v1.0.1 $tag" ] ||
  fail "the hook ran '$(calls)'; it must stop at the refused tag's check"

# A branch head pushed with a release tag still runs check:clean.
run_hook "refs/heads/feature/x $sha refs/heads/feature/x $zero" "refs/tags/v1.0.0 $tag refs/tags/v1.0.0 $zero" ||
  fail "the hook refused a branch head pushed with a release tag"
[ "$(calls)" = "$(printf 'check-release-tag v1.0.0 %s\nrun check:clean -- %s' "$tag" "$sha")" ] ||
  fail "the hook ran '$(calls)'; it must check the tag, then run check:clean on the head"

# Deleting a tag, and pushing a tag outside v*, which starts no release: no
# check.
run_hook "(delete) $zero refs/tags/v1.0.1 $tag" || fail "the hook refused a tag's deletion"
run_hook "refs/tags/scratch $tag refs/tags/scratch $zero" || fail "the hook refused a tag outside v*"
[ -z "$(calls)" ] || fail "the hook ran '$(calls)' for a tag outside v*"

if false; then # slice 83: the real release-tag check, two cases
# The real tag check: a repository whose main holds the release pull
# request's merge, its changelog cut for 1.0.0 and tagged v1.0.0, with the
# check and its changelog script in its scripts/. The stub gh says main
# contains every commit, and gives the release-preflight state written in
# $tmp/preflight, none until then.
GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
repo="$tmp/repo"
git -c init.defaultBranch=main init -q "$repo"
printf '# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-10-29\n\n### Added\n\n- The store.\n' >"$repo/CHANGELOG.md"
git -C "$repo" add CHANGELOG.md
git -C "$repo" commit -q -m "chore: release 1.0.0"
git -C "$repo" tag -a -m "Release 1.0.0" v1.0.0
mkdir "$repo/scripts"
cp "$scripts/check-release-tag.sh" "$scripts/changelog.mjs" "$repo/scripts/"
cat >"$tmp/bin/gh" <<EOF
#!/bin/sh
case "\$2" in
  */compare/*) echo ahead ;;
  */status) cat "$tmp/preflight" 2>/dev/null || true ;;
  *) exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/gh"
release_tag="$(git -C "$repo" rev-parse refs/tags/v1.0.0)"
released="$(git -C "$repo" rev-parse HEAD)"
push_release() {
  rm -f "$tmp/calls"
  echo "refs/tags/v1.0.0 $release_tag refs/tags/v1.0.0 $zero" |
    (cd "$repo" && PATH="$tmp/bin:$PATH" sh "$hook" >"$tmp/out" 2>&1)
}

if push_release; then
  fail "the hook let through a tag whose commit the release preflight has not passed"
fi
grep -qF "$released has no release-preflight success on GitHub (no status): run npm run release:preflight $released" "$tmp/out" ||
  fail "the hook's refusal does not send the operator to the preflight: $(cat "$tmp/out")"
[ -z "$(calls)" ] || fail "the hook ran '$(calls)' for a refused tag"

echo success >"$tmp/preflight"
push_release || fail "the hook refused a tag whose commit passed the release preflight: $(cat "$tmp/out")"
[ -z "$(calls)" ] || fail "the hook ran '$(calls)' for a release tag"
fi

[ "$status" -eq 0 ] && echo "pre-push.test: main, master and develop are refused before any check, other branch heads are checked, and v* tags pass the release-tag check; 2 cases wait for slice 83"
exit "$status"
