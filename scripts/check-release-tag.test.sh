#!/bin/sh
# npm run test:scripts: proves the release-tag check (ADR 0106) refuses a tag
# the repository does not hold, a lightweight tag, a name off
# vMAJOR.MINOR.PATCH, a changelog out of form or without the version's
# section, and a commit main on GitHub does not contain, each with its next
# step, and takes a tag that meets them all. Each case tags a commit of a
# throwaway repository and runs the check there, as the pre-push hook does; a
# stub gh on PATH answers GitHub's compare of a commit with main from the list
# of main's commits. The old cases for the release preflight's success and for
# a refusal on GitHub's runner wait for slice 83, the release workflow: search
# for "slice 83:".
set -eu
# The fixture's own git commands must not follow an inherited GIT_DIR either:
# `git init` and `git commit` would write into that repository.
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars)
# From slice 83 the check marks its refusals for GitHub's run page under
# Actions; the cases read its plain lines, wherever test:scripts runs.
unset GITHUB_ACTIONS
check="$(cd "$(dirname "$0")" && pwd)/check-release-tag.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# No global or system config of this machine (a signing key, a hooks path)
# reaches the fixture's commits and tags.
GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL

repo="$tmp/repo"
git -c init.defaultBranch=main init -q "$repo"
# Commits CHANGELOG.md with the given release headings under [Unreleased],
# each with one Added entry, and prints the commit.
release() {
  {
    printf '# Changelog\n\n## [Unreleased]\n'
    for heading in "$@"; do printf '\n%s\n\n### Added\n\n- The store.\n' "$heading"; done
  } >"$repo/CHANGELOG.md"
  git -C "$repo" add CHANGELOG.md
  git -C "$repo" commit -q --allow-empty -m "chore: $*"
  git -C "$repo" rev-parse HEAD
}
before="$(release)"
released="$(release "## [1.0.0] - 2026-10-28")"
unformed="$(release "## [1.0.0] - 2026-10-28" "## [0.9] - 2026-10-01")"
git -C "$repo" switch -q -c feature "$released"
branch="$(release "## [1.0.0] - 2026-10-28")"
# main on GitHub: every commit made on the fixture's main.
git -C "$repo" rev-list main >"$tmp/main"

mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<EOF
#!/bin/sh
# gh api repos/{owner}/{repo}/compare/<commit>...main: identical or ahead
# when main contains the commit, diverged when it does not.
# gh api repos/{owner}/{repo}/commits/<commit>/status with the --jq that
# picks release-preflight: the commit's state, or nothing.
echo "\$*" >>"$tmp/gh-calls"
case "\$2" in
  */compare/*)
    commit="\${2##*/compare/}"
    commit="\${commit%...main}"
    if grep -qx "\$commit" "$tmp/main"; then echo ahead; else echo diverged; fi
    ;;
  */status)
    commit="\${2##*/commits/}"
    commit="\${commit%/status}"
    sed -n "s/^\$commit //p" "$tmp/statuses"
    ;;
  *) exit 1 ;;
esac
EOF
chmod +x "$tmp/bin/gh"

status=0
fail() {
  echo "check-release-tag.test: $1" >&2
  status=1
}

# Tags $2 as $1, annotated unless $3 is "lightweight", replacing any tag of
# that name.
tag() {
  git -C "$repo" tag -d "$1" >/dev/null 2>&1 || true
  if [ "${3:-}" = lightweight ]; then
    git -C "$repo" tag "$1" "$2"
  else
    git -C "$repo" tag -a -m "Release $1" "$1" "$2"
  fi
}
run_check() { (cd "$repo" && PATH="$tmp/bin:$PATH" sh "$check" "$@" >"$tmp/out" 2>&1); }

# Fails unless the check refuses the tag $1 with each of the messages after it.
refuses() {
  tag_name="$1"
  shift
  if run_check "$tag_name"; then
    fail "the check took $tag_name; it must refuse it with: $*"
    return
  fi
  for message in "$@"; do
    grep -qF -- "$message" "$tmp/out" || fail "the check refused $tag_name without '$message': $(cat "$tmp/out")"
  done
}

# A tag the repository does not hold: a typo, or the check run before the
# tag was made. Nothing to delete, so not a lightweight tag's refusal.
refuses v1.0.9 "v1.0.9 is no tag in this repository" "git tag -a"
grep -q "lightweight" "$tmp/out" && fail "the check called a missing tag lightweight: $(cat "$tmp/out")"

tag v1.0.0 "$released" lightweight
refuses v1.0.0 "v1.0.0 is a lightweight tag" "git tag -d v1.0.0" "git tag -a"

tag v1.0 "$released"
refuses v1.0 "v1.0 is not named vMAJOR.MINOR.PATCH" "git tag -d v1.0"

# v1.0.0 and v1.0.1 of 2026-10-28: a commit of main before the release pull
# request had cut the version's section.
tag v1.0.0 "$before"
refuses v1.0.0 "the changelog at $before has no [1.0.0]" "merge the release pull request"

tag v1.0.0 "$unformed"
refuses v1.0.0 '"## [0.9] - 2026-10-01" is neither' "the changelog at $unformed is out of form"

# A commit of a branch, its changelog cut as a release's would be.
tag v1.0.0 "$branch"
refuses v1.0.0 "v1.0.0 names $branch, which main on GitHub does not contain (diverged)" "tag a commit of main"

tag v1.0.0 "$released"
if false; then # slice 83: the release preflight's success, three cases
# The release-preflight state of each commit that has one, "<commit> <state>"
# a line, as the combined status gives each context's newest state.
: >"$tmp/statuses"
# The release pull request's merge on main, tagged before the release
# preflight passed on it: no status yet, then a failure, the newest state
# GitHub's combined status gives for the context.
refuses v1.0.0 "$released has no release-preflight success on GitHub (no status)" \
  "run npm run release:preflight $released" "push the tag again once it passes"
grep -q "^api repos/{owner}/{repo}/commits/$released/status " "$tmp/gh-calls" ||
  fail "the check did not read $released's release-preflight status from GitHub's combined status: $(cat "$tmp/gh-calls")"
echo "$released failure" >"$tmp/statuses"
refuses v1.0.0 "$released has no release-preflight success on GitHub (failure)" "run npm run release:preflight $released"

# On GitHub's runner the tag is already pushed, so the next step after the
# preflight is the run's own re-run.
(cd "$repo" && GITHUB_ACTIONS=true PATH="$tmp/bin:$PATH" sh "$check" v1.0.0 >"$tmp/out" 2>&1) &&
  fail "the check took a commit without the preflight's success under Actions"
grep -q "^::error::$released has no release-preflight success on GitHub (failure): run npm run release:preflight $released on the Mac, then re-run this run's failed jobs" "$tmp/out" ||
  fail "the check's refusal under Actions does not send the operator to the preflight and a re-run: $(cat "$tmp/out")"
echo "$released success" >"$tmp/statuses"
fi

# The release pull request's merge on main, tagged: read from its ref, and
# from the object the pre-push hook is given.
run_check v1.0.0 || fail "the check refused a release tag: $(cat "$tmp/out")"
run_check v1.0.0 "$(git -C "$repo" rev-parse refs/tags/v1.0.0)" ||
  fail "the check refused a release tag's object: $(cat "$tmp/out")"
grep -q "^api repos/{owner}/{repo}/compare/$released\.\.\.main " "$tmp/gh-calls" ||
  fail "the check did not ask GitHub whether main contains $released: $(cat "$tmp/gh-calls")"

if false; then # slice 83: a refusal on GitHub's runner, one case
# On GitHub's runner a refusal is an error on the run's page.
tag v1.0.0 "$released" lightweight
(cd "$repo" && GITHUB_ACTIONS=true PATH="$tmp/bin:$PATH" sh "$check" v1.0.0 >"$tmp/out" 2>&1) &&
  fail "the check took a lightweight tag under Actions"
grep -q "^::error::v1.0.0 is a lightweight tag" "$tmp/out" ||
  fail "the check's refusal under Actions is not an ::error:: line: $(cat "$tmp/out")"
fi

[ "$status" -eq 0 ] && echo "check-release-tag.test: missing tags, lightweight tags, names off the form, changelogs without the version's section and commits off main are refused; a release tag is taken; 4 cases wait for slice 83"
exit "$status"
