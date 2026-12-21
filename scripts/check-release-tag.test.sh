#!/bin/sh
# npm run test:scripts: proves the release-tag check (ADRs 0106 and 0153)
# refuses a tag the repository does not hold, a lightweight tag, a name off
# vMAJOR.MINOR.PATCH, a changelog out of form or without the version's
# section, a commit main on GitHub does not contain, and a release with a
# commit since the release before that came from no merged pull request, or
# from one whose head has no successful check, each with its next step, and
# takes a tag that meets them all. On GitHub's runner a refusal is one
# ::error:: line. Each case tags a commit of a throwaway repository and runs
# the check there; a stub gh on PATH answers for GitHub from the fixture's
# files: main's commits, GitHub's release tags, each commit's pull request
# and each head's check.
set -eu
# The fixture's own git commands must not follow an inherited GIT_DIR either:
# `git init` and `git commit` would write into that repository.
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars)
# On GitHub's runner the check marks its refusals for the run's page; the
# cases read its plain lines, wherever test:scripts runs, and set
# GITHUB_ACTIONS where they read the marks.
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
# GitHub's v0.8.0, then more commits than a page of GitHub's compare holds,
# then GitHub's v0.9.0, the release before v1.0.0.
shipped="$(release)"
pages=0
while [ "$pages" -lt 100 ]; do
  git -C "$repo" commit -q --allow-empty -m "fix: change $pages"
  pages=$((pages + 1))
done
previous="$(release)"
before="$(release)"
released="$(release "## [1.0.0] - 2026-10-28")"
unformed="$(release "## [1.0.0] - 2026-10-28" "## [0.9] - 2026-10-01")"
git -C "$repo" switch -q -c feature "$released"
branch="$(release "## [1.0.0] - 2026-10-28")"
# main on GitHub: every commit made on the fixture's main.
git -C "$repo" rev-list main >"$tmp/main"
# GitHub's release tags, "<tag> <commit>" a line.
printf 'v0.8.0 %s\nv0.9.0 %s\n' "$shipped" "$previous" >"$tmp/github-tags"
# Every commit of main came from a merged pull request whose head passed
# check: "<commit> <number> <head>" a line in $tmp/pulls, and
# "<head> <conclusions>" a line in $tmp/checks.
reviewed() {
  awk '{ printf "%s %d %040d\n", $1, NR + 100, NR + 100 }' "$tmp/main" >"$tmp/pulls"
  awk '{ print $3, "success" }' "$tmp/pulls" >"$tmp/checks"
}
reviewed

mkdir "$tmp/bin"
{
  printf "#!/bin/sh\ntmp='%s'\nrepo='%s'\n" "$tmp" "$repo"
  cat <<'EOF'
# gh api <path> [--paginate] --jq <filter>: what the filter the check gives
# prints, from the fixture's files. A page of GitHub's compare holds per_page
# commits, and gh reads the pages after the first only with --paginate.
echo "$*" >>"$tmp/gh-calls"
path="$2"
case "$path" in
  */git/matching-refs/tags/v)
    # .[].ref: GitHub's v* tags.
    sed 's|^\([^ ]*\) .*|refs/tags/\1|' "$tmp/github-tags"
    ;;
  */compare/*...main)
    # .status: identical or ahead when main contains the commit, diverged
    # when it does not.
    commit="${path##*/compare/}"
    commit="${commit%...main}"
    if grep -qx "$commit" "$tmp/main"; then echo ahead; else echo diverged; fi
    ;;
  */compare/*)
    # .commits[].sha: the commits from a tag on GitHub to a commit, oldest
    # first.
    range="${path##*/compare/}"
    range="${range%%\?*}"
    base="$(sed -n "s/^${range%%...*} //p" "$tmp/github-tags")"
    [ -n "$base" ] || exit 1
    page=250
    case "$path" in
      *per_page=*)
        page="${path##*per_page=}"
        page="${page%%&*}"
        ;;
    esac
    case " $* " in *" --paginate "*) page=1000000 ;; esac
    git -C "$repo" rev-list --reverse "$base..${range#*...}" | head -n "$page"
    ;;
  */commits/*/pulls)
    # "<number> <head>" of the merged pull request the commit came from.
    commit="${path##*/commits/}"
    sed -n "s/^${commit%/pulls} //p" "$tmp/pulls"
    ;;
  */commits/*/check-runs\?check_name=check)
    # The conclusions of the head's check runs named check, joined by ", ".
    head="${path##*/commits/}"
    sed -n "s/^${head%/check-runs*} //p" "$tmp/checks"
    ;;
  *) exit 1 ;;
esac
EOF
} >"$tmp/bin/gh"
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
refuses v1.0.9 "v1.0.9 is no tag in this repository" \
  "cut its version on a branch and merge the release pull request, whose run makes the tag"
grep -q "lightweight" "$tmp/out" && fail "the check called a missing tag lightweight: $(cat "$tmp/out")"
# Only a release's run makes a release tag (ADR 0153), so no next step makes,
# deletes or pushes one by hand.
grep -qF "git tag" "$tmp/out" && fail "the check's refusal of a missing tag sends the operator to tag by hand: $(cat "$tmp/out")"

tag v1.0.0 "$released" lightweight
refuses v1.0.0 "v1.0.0 is a lightweight tag" "re-run that run" \
  "cut its version on a branch and merge the release pull request"
grep -qF "git tag" "$tmp/out" && fail "the check's refusal of a lightweight tag sends the operator to tag by hand: $(cat "$tmp/out")"

tag v1.0 "$released"
refuses v1.0 "v1.0 is not named vMAJOR.MINOR.PATCH" "check its name"
grep -qF "git tag" "$tmp/out" && fail "the check's refusal of a name off the form sends the operator to tag by hand: $(cat "$tmp/out")"
# A release's next step is its release pull request, whose run makes the tag
# (ADR 0153), and never a tag made by hand.
grep -qF "a release's run names its tag after the version its release pull request cuts" "$tmp/out" ||
  fail "the check's refusal of a name off the form doesn't say where a release's tag comes from: $(cat "$tmp/out")"

# v1.0.0 and v1.0.1 of 2026-10-28: a commit of main before the release pull
# request had cut the version's section.
tag v1.0.0 "$before"
refuses v1.0.0 "the changelog at $before has no [1.0.0]" "merge the release pull request"
grep -qF "merge the release pull request that cuts it, and the release's run makes the tag" "$tmp/out" ||
  fail "the check's refusal of a changelog without the version sends the operator to tag by hand: $(cat "$tmp/out")"

tag v1.0.0 "$unformed"
refuses v1.0.0 '"## [0.9] - 2026-10-01" is neither' "the changelog at $unformed is out of form"
# The one of these the release's run can meet: a red pull request merged.
(cd "$repo" && GITHUB_ACTIONS=true PATH="$tmp/bin:$PATH" sh "$check" v1.0.0 >"$tmp/out" 2>&1) &&
  fail "the check took a changelog out of form under Actions"
grep -qx "::error::the changelog at $unformed is out of form (above): fix it in a pull request of its own, then cut the release again in a release pull request" "$tmp/out" ||
  fail "the check's refusal of a changelog out of form under Actions doesn't send the operator to a pull request: $(cat "$tmp/out")"

# A commit with no CHANGELOG.md is no release's.
git -C "$repo" switch -q -c no-changelog "$released"
git -C "$repo" rm -q CHANGELOG.md
git -C "$repo" commit -q -m "chore: no changelog"
nothing="$(git -C "$repo" rev-parse HEAD)"
git -C "$repo" switch -q feature
tag v1.0.0 "$nothing"
refuses v1.0.0 "v1.0.0 names $nothing, which has no CHANGELOG.md" \
  "a release is the merge of its release pull request into main, whose run makes the tag"

# A commit of a branch, its changelog cut as a release's would be.
tag v1.0.0 "$branch"
refuses v1.0.0 "v1.0.0 names $branch, which main on GitHub does not contain (diverged)" "merge its release pull request into main"
grep -qF "merge its release pull request into main, whose run makes the tag" "$tmp/out" ||
  fail "the check's refusal of a commit off main sends the operator to tag by hand: $(cat "$tmp/out")"

tag v1.0.0 "$released"
# A commit since the release before that came from no merged pull request:
# pushed to main past review.
grep -v "^$before " "$tmp/pulls" >"$tmp/pulls.next" && mv "$tmp/pulls.next" "$tmp/pulls"
refuses v1.0.0 "$before came from no merged pull request on GitHub" "find how it reached main"
grep -q "^api repos/{owner}/{repo}/compare/v0.9.0\.\.\.$released" "$tmp/gh-calls" ||
  fail "the check did not ask GitHub for the commits since v0.9.0, the release before: $(cat "$tmp/gh-calls")"
grep -q "^api repos/{owner}/{repo}/commits/$before/pulls " "$tmp/gh-calls" ||
  fail "the check did not ask GitHub which pull request $before came from: $(cat "$tmp/gh-calls")"
reviewed

# A commit whose pull request's head has no successful check: merged before
# check had run, then with check failed, the newest conclusion GitHub gives.
pull="$(sed -n "s/^$before //p" "$tmp/pulls")"
number="${pull% *}"
head="${pull#* }"
grep -v "^$head " "$tmp/checks" >"$tmp/checks.next" && mv "$tmp/checks.next" "$tmp/checks"
refuses v1.0.0 "$before came from pull request #$number, whose head $head has no successful check on GitHub (no check run)" \
  "re-run the check on pull request #$number, then run this check again"
grep -q "^api repos/{owner}/{repo}/commits/$head/check-runs?check_name=check " "$tmp/gh-calls" ||
  fail "the check did not read the check runs named check of $head, the head of #$number: $(cat "$tmp/gh-calls")"
echo "$head failure" >>"$tmp/checks"
refuses v1.0.0 "$before came from pull request #$number, whose head $head has no successful check on GitHub (failure)"

# On GitHub's runner the release's own run checks the tag, so the next step
# after the check is that run's re-run.
(cd "$repo" && GITHUB_ACTIONS=true PATH="$tmp/bin:$PATH" sh "$check" v1.0.0 >"$tmp/out" 2>&1) &&
  fail "the check took a commit whose pull request failed check under Actions"
grep -qx "::error::$before came from pull request #$number, whose head $head has no successful check on GitHub (failure): re-run the check on pull request #$number, then re-run this run's failed jobs" "$tmp/out" ||
  fail "the check's refusal under Actions does not send the operator to the pull request's check and a re-run: $(cat "$tmp/out")"
reviewed

# A release that brings more commits than a page of GitHub's compare holds,
# since v0.8.0, its unreviewed commit on the second page. GitHub holds
# v1.0.0 too, as when the release's run checks its tag again after pushing
# it: the release before is the newest below it.
printf 'v0.8.0 %s\nv1.0.0 %s\n' "$shipped" "$released" >"$tmp/github-tags"
grep -v "^$before " "$tmp/pulls" >"$tmp/pulls.next" && mv "$tmp/pulls.next" "$tmp/pulls"
refuses v1.0.0 "$before came from no merged pull request on GitHub"
printf 'v0.8.0 %s\nv0.9.0 %s\n' "$shipped" "$previous" >"$tmp/github-tags"
reviewed

# No release before it on GitHub: nothing says which commits v1.0.0 brings.
: >"$tmp/github-tags"
refuses v1.0.0 "GitHub holds no release before v1.0.0, so nothing says which commits it brings" "check the tags on GitHub"
printf 'v0.8.0 %s\nv0.9.0 %s\n' "$shipped" "$previous" >"$tmp/github-tags"

# The release pull request's merge on main, tagged: read from its ref, and
# from the object its ref holds.
run_check v1.0.0 || fail "the check refused a release tag: $(cat "$tmp/out")"
run_check v1.0.0 "$(git -C "$repo" rev-parse refs/tags/v1.0.0)" ||
  fail "the check refused a release tag's object: $(cat "$tmp/out")"
grep -q "^api repos/{owner}/{repo}/compare/$released\.\.\.main " "$tmp/gh-calls" ||
  fail "the check did not ask GitHub whether main contains $released: $(cat "$tmp/gh-calls")"
grep -qF "every commit since v0.9.0 came from a merged pull request whose head passed check" "$tmp/out" ||
  fail "the check took a release tag without saying its commits since v0.9.0 were reviewed and checked: $(cat "$tmp/out")"

# On GitHub's runner a refusal is one error line on the run's page.
tag v1.0.0 "$released" lightweight
(cd "$repo" && GITHUB_ACTIONS=true PATH="$tmp/bin:$PATH" sh "$check" v1.0.0 >"$tmp/out" 2>&1) &&
  fail "the check took a lightweight tag under Actions"
# shellcheck disable=SC2015 # Either that fails fails the case.
[ "$(grep -c . "$tmp/out")" -eq 1 ] && grep -q "^::error::v1.0.0 is a lightweight tag" "$tmp/out" ||
  fail "the check's refusal under Actions is not one ::error:: line: $(cat "$tmp/out")"

[ "$status" -eq 0 ] && echo "check-release-tag.test: missing tags, lightweight tags, names off the form, changelogs without the version's section, commits off main and commits since the release before that no pull request with a successful check brought are refused, as one ::error:: line on GitHub's runner; a release tag is taken"
exit "$status"
