#!/bin/sh
# npm run check:clean [<commit>]
# Runs `npm run check` as the check on GitHub sees it: from a fresh clone at
# the given commit (HEAD by default), so nothing that git ignores on this Mac
# (apps/storefront/.env.local, apps/backend/.medusa/types, the Turborepo
# cache) can make the check pass here and fail there, and on the Node version
# of .nvmrc, the one ci.yml installs. The clone holds committed work only:
# commit first. An agent runs it when the owner asks; no hook runs it (ADR 0152).
set -eu
# git exports GIT_DIR to a hook, and in a linked worktree it is that
# worktree's absolute git dir: inherited, it would make the clone's checkout
# move the pushing worktree's HEAD and index instead. Every git command here
# finds its repository from its directory (npm run test:scripts holds it).
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars)
root="$(cd "$(dirname "$0")/.." && pwd)"
commit="$(git -C "$root" rev-parse "${1:-HEAD}")"
expected="$(cat "$root/.nvmrc")"
case "$(node -v)" in
  "v$expected."*) ;;
  *)
    echo "check:clean: node $(node -v) is not the Node $expected of .nvmrc that ci.yml runs on: switch (fnm use, nvm use) and rerun" >&2
    exit 1
    ;;
esac
clone="$(mktemp -d)"
trap 'rm -rf "$clone"' EXIT
git -C "$root" clone --quiet "$root" "$clone"
git -C "$clone" checkout --quiet --detach "$commit"
echo "check:clean: $(git -C "$clone" rev-parse --short HEAD) in $clone"
cd "$clone"
# Not --silent: when npm refuses an install script that nobody decided about,
# its error names the package, and that line must show here (ADR 0015).
npm ci --loglevel=error --no-audit --no-fund
npm run check
