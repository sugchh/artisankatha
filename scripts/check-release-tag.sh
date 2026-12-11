#!/bin/sh
# sh scripts/check-release-tag.sh <tag> [<object>]
# The release-tag check (ADR 0106): the pre-push hook runs it for every v*
# tag pushed, before the tag leaves the machine. A release tag is annotated,
# named vMAJOR.MINOR.PATCH, on a commit whose changelog is in form with the
# version's section, and on a commit that main on GitHub contains. The first
# condition the tag fails stops the check with what to do next. The old
# store's last condition, the release preflight's success, comes with the
# release workflow (slice 83).
#
# Run it inside the repository. The tag is read from the local
# repository: <object> is what its ref holds, the object git gives the hook
# for a pushed tag, and defaults to refs/tags/<tag>. GitHub is read through
# gh alone, with the operator's own sign-in.
set -eu
tag="$1"
object="${2:-refs/tags/$tag}"

refuse() {
  echo "check-release-tag: $1" >&2
  exit 1
}

# In this repository: a typo, or the check run before the tag was made.
type="$(git cat-file -t "$object" 2>/dev/null)" ||
  refuse "$tag is no tag in this repository: check its name, or make it first with git tag -a"

# Annotated, so the tag carries the release's notes.
[ "$type" = tag ] ||
  refuse "$tag is a lightweight tag, and a release tag is annotated: delete it (git tag -d $tag) and tag again with git tag -a"

# vMAJOR.MINOR.PATCH, the only form CHANGELOG.md's release headings take.
echo "$tag" | grep -Eqx 'v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)' ||
  refuse "$tag is not named vMAJOR.MINOR.PATCH, and names no version: delete it (git tag -d $tag) and tag the version"
version="${tag#v}"

commit="$(git rev-parse "$object^{commit}")"

# The changelog at the tagged commit, never this checkout's: in form, with
# the version's section, which the release pull request cuts and the tag's
# notes come from.
changelog="$(mktemp)"
changelog_script="$(dirname "$0")/changelog.mjs"
trap 'rm -f "$changelog"' EXIT
git show "$commit:CHANGELOG.md" >"$changelog" 2>/dev/null ||
  refuse "$tag names $commit, which has no CHANGELOG.md: tag a commit of main"
node "$changelog_script" check --file "$changelog" >/dev/null ||
  refuse "the changelog at $commit is out of form (above): fix it on a branch and merge it into main, then tag main's commit"
node "$changelog_script" notes "$version" --file "$changelog" >/dev/null 2>&1 ||
  refuse "the changelog at $commit has no [$version]: merge the release pull request that cuts it first, then tag its commit of main"

# main on GitHub contains the commit, read from GitHub rather than from a
# local main or origin/main that may be stale. compare/<commit>...main is
# main's side of the comparison: identical or ahead when main contains it.
compare_status="$(gh api "repos/{owner}/{repo}/compare/$commit...main" --jq .status)" ||
  refuse "GitHub did not say whether main contains $commit (gh's answer above): check gh auth status, then push the tag again"
case "$compare_status" in
  identical | ahead) ;;
  *) refuse "$tag names $commit, which main on GitHub does not contain ($compare_status): tag a commit of main" ;;
esac

echo "check-release-tag: $tag is a release tag: annotated, on $commit of main, with its section in the changelog"
