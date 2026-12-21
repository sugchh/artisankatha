#!/bin/sh
# sh scripts/check-release-tag.sh <tag> [<object>]
# The release-tag check (ADRs 0106 and 0153): the release's run on GitHub
# makes the tag in its runner and runs this on it, before anything is built.
# A release tag is annotated, named vMAJOR.MINOR.PATCH, on a commit whose
# changelog is in form with the version's section, and on a commit that main
# on GitHub contains, and every commit on main since the release before came
# from a merged pull request whose head passed check. The first condition the
# tag fails stops the check with what to do next.
#
# Run it inside the repository. The tag is read from the local repository:
# <object> is what its ref holds, and defaults to refs/tags/<tag>. The
# release's run gives none, and the pre-push hook no longer runs this: it
# stays while a case of check-release-tag.test.sh reads a tag through it.
# GitHub is read through gh alone, with the runner's token or the operator's
# own sign-in.
set -eu
tag="$1"
object="${2:-refs/tags/$tag}"

# On GitHub's runner a refusal is a workflow command, one error line on the
# run's page, and the step after a fix is that run's re-run.
refuse() {
  if [ "${GITHUB_ACTIONS:-}" = true ]; then
    echo "::error::$1"
  else
    echo "check-release-tag: $1" >&2
  fi
  exit 1
}
again="run this check again"
[ "${GITHUB_ACTIONS:-}" = true ] && again="re-run this run's failed jobs"

# In this repository: a typo, or the check run before the tag was made.
type="$(git cat-file -t "$object" 2>/dev/null)" ||
  refuse "$tag is no tag in this repository: check its name, or cut its version on a branch and merge the release pull request, whose run makes the tag"

# Annotated, so the tag carries the release's notes.
[ "$type" = tag ] ||
  refuse "$tag is a lightweight tag, and a release tag is annotated, made by the release's own run: re-run that run, or cut its version on a branch and merge the release pull request"

# vMAJOR.MINOR.PATCH, the only form CHANGELOG.md's release headings take.
echo "$tag" | grep -Eqx 'v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)' ||
  refuse "$tag is not named vMAJOR.MINOR.PATCH, and names no version: check its name; a release's run names its tag after the version its release pull request cuts"
version="${tag#v}"

commit="$(git rev-parse "$object^{commit}")"

# The changelog at the tagged commit, never this checkout's: in form, with
# the version's section, which the release pull request cuts and the tag's
# notes come from.
changelog="$(mktemp)"
changelog_script="$(dirname "$0")/changelog.mjs"
trap 'rm -f "$changelog"' EXIT
git show "$commit:CHANGELOG.md" >"$changelog" 2>/dev/null ||
  refuse "$tag names $commit, which has no CHANGELOG.md, so it is no release: a release is the merge of its release pull request into main, whose run makes the tag"
node "$changelog_script" check --file "$changelog" >/dev/null ||
  refuse "the changelog at $commit is out of form (above): fix it in a pull request of its own, then cut the release again in a release pull request"
node "$changelog_script" notes "$version" --file "$changelog" >/dev/null 2>&1 ||
  refuse "the changelog at $commit has no [$version]: merge the release pull request that cuts it, and the release's run makes the tag"

# main on GitHub contains the commit, read from GitHub rather than from a
# local main or origin/main that may be stale. compare/<commit>...main is
# main's side of the comparison: identical or ahead when main contains it.
compare_status="$(gh api "repos/{owner}/{repo}/compare/$commit...main" --jq .status)" ||
  refuse "GitHub did not say whether main contains $commit (gh's answer above): check gh auth status, then $again"
case "$compare_status" in
  identical | ahead) ;;
  *) refuse "$tag names $commit, which main on GitHub does not contain ($compare_status): merge its release pull request into main, whose run makes the tag" ;;
esac

# Every commit since the release before came from a merged pull request
# (ADR 0153). The release before is GitHub's newest v* tag below this one,
# and GitHub lists the commits since it a page at a time.
tags="$(gh api "repos/{owner}/{repo}/git/matching-refs/tags/v" --paginate --jq '.[].ref')" ||
  refuse "GitHub did not list its release tags (gh's answer above): check gh auth status, then $again"
# GitHub's release versions and this one, in version order.
versions="$(
  echo "$tags" | sed -n 's|^refs/tags/v||p' |
    grep -Ex '(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)' || true
  echo "$version"
)"
previous="$(echo "$versions" | sort -u -t. -k1,1n -k2,2n -k3,3n |
  awk -v version="$version" '$0 == version { print prior; exit } { prior = $0 }')"
[ -n "$previous" ] ||
  refuse "GitHub holds no release before $tag, so nothing says which commits it brings: check the tags on GitHub, then $again"
commits="$(gh api "repos/{owner}/{repo}/compare/v$previous...$commit?per_page=100" --paginate --jq '.commits[].sha')" ||
  refuse "GitHub did not list the commits since v$previous (gh's answer above): check gh auth status, then $again"
for sha in $commits; do
  pull="$(gh api "repos/{owner}/{repo}/commits/$sha/pulls" --jq 'first(.[] | select(.merged_at != null)) | "\(.number) \(.head.sha)"')" ||
    refuse "GitHub did not say which pull request $sha came from (gh's answer above): check gh auth status, then $again"
  [ -n "$pull" ] ||
    refuse "$sha came from no merged pull request on GitHub, and a release carries only reviewed commits: find how it reached main; if GitHub has yet to link it to its pull request, $again"
  number="${pull% *}"
  head="${pull#* }"
  # The pull request's head passed check, the job that is green only when
  # every job of the pull request's check passed or was skipped (ADR 0142).
  conclusions="$(gh api "repos/{owner}/{repo}/commits/$head/check-runs?check_name=check" --jq '[.check_runs[] | .conclusion // .status] | join(", ")')" ||
    refuse "GitHub did not give the check of pull request #$number's head $head (gh's answer above): check gh auth status, then $again"
  case ", $conclusions, " in
    *", success, "*) ;;
    *) refuse "$sha came from pull request #$number, whose head $head has no successful check on GitHub (${conclusions:-no check run}): re-run the check on pull request #$number, then $again" ;;
  esac
done

echo "check-release-tag: $tag is a release tag: annotated, on $commit of main, with its section in the changelog, and every commit since v$previous came from a merged pull request whose head passed check"
