#!/bin/sh
# npm run test:scripts: proves check-clean.sh clones and checks out the
# requested commit without touching the checkout it runs from, when git's
# repository variables arrive in its environment (check-clean.sh says why
# they do). The test builds a throwaway repository with two commits and a
# linked worktree on the second, runs a copy of check-clean.sh there for the
# first commit with GIT_DIR set as git sets it for a hook in a linked
# worktree, and stands a stub npm on PATH for the script's `npm ci` and
# `npm run check`, which records the clone's own HEAD.
set -eu
# The fixture's own git commands must not follow an inherited GIT_DIR either:
# `git init` and `git commit` would write into that repository.
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars)
script="$(cd "$(dirname "$0")" && pwd)/check-clean.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# No global or system config of this machine (a signing key, a hooks path)
# reaches the fixture's commits.
GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL

repo="$tmp/repo"
worktree="$tmp/worktree"
git -c init.defaultBranch=main init --quiet "$repo"
mkdir "$repo/scripts"
cp "$script" "$repo/scripts/check-clean.sh"
# check-clean.sh refuses a Node other than .nvmrc's; the fixture names the one
# running here, so the test does not depend on the machine's Node.
node -p 'process.versions.node.split(".")[0]' >"$repo/.nvmrc"
echo one >"$repo/piece.txt"
git -C "$repo" add .
git -C "$repo" commit --quiet -m one
echo two >"$repo/piece.txt"
git -C "$repo" commit --quiet -am two
git -C "$repo" worktree add --quiet -b pushing "$worktree"
first="$(git -C "$repo" rev-parse HEAD~1)"
second="$(git -C "$repo" rev-parse HEAD)"

mkdir "$tmp/bin"
cat >"$tmp/bin/npm" <<EOF
#!/bin/sh
# --git-dir names the clone's repository outright, so an inherited GIT_DIR
# cannot answer in its place.
[ "\$1" = ci ] || git --git-dir="\$PWD/.git" rev-parse HEAD >"$tmp/clone-head"
EOF
chmod +x "$tmp/bin/npm"

status=0
fail() {
  echo "check-clean.test: $1" >&2
  status=1
}

# A failing run still reaches the assertions below, which say what it broke.
(
  cd "$worktree" &&
    GIT_DIR="$(git rev-parse --absolute-git-dir)" PATH="$tmp/bin:$PATH" \
      sh scripts/check-clean.sh "$first" >/dev/null
) || fail "check-clean.sh exited non-zero"

head="$(git -C "$worktree" rev-parse HEAD)"
branch="$(git -C "$worktree" symbolic-ref -q HEAD || echo 'a detached HEAD')"
changes="$(git -C "$worktree" status --porcelain | tr '\n' ' ')"
clone_head="$(cat "$tmp/clone-head" 2>/dev/null || echo unknown)"

[ "$head" = "$second" ] || fail "the worktree's HEAD moved to $head; it must stay at $second"
[ "$branch" = refs/heads/pushing ] || fail "the worktree is on $branch; it must stay on refs/heads/pushing"
[ -z "$changes" ] || fail "the worktree shows changes it did not make: $changes"
[ "$clone_head" = "$first" ] || fail "the clone's HEAD is $clone_head; it must be the requested $first"

[ "$status" -eq 0 ] && echo "check-clean.test: a linked worktree keeps its HEAD and index; the clone checks out the requested commit"
exit "$status"
