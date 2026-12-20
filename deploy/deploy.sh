#!/usr/bin/env bash
# bash deploy/deploy.sh
# Puts main's newest commit on the store's server (ADR 0148): builds its two images and pushes them,
# copies the project's files to the server, switches the server to the commit, and reads the live
# store from outside. Run it from a terminal on your Mac: the server asks for ops's password, and for
# any setting it lacks. Run it again after a stop: an image already pushed is not built again.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n== %s\n' "$1"; }
refuse() {
  echo "deploy: $1" >&2
  exit 1
}

# Docker builds from the files in this folder, so they must be the commit's and nothing else's.
[ -z "$(git status --porcelain)" ] || refuse "git status isn't empty: an image must hold the commit and nothing else"
git fetch --quiet origin main
sha="$(git rev-parse HEAD)"
[ "$sha" = "$(git rev-parse origin/main)" ] || refuse "this isn't GitHub's newest main: git switch main && git pull"

# image <app> <platforms> [<build argument>…]: builds one app's image of the commit and pushes it,
# unless the registry has it.
image() {
  local app="$1" platforms="$2" name="ghcr.io/sugchh/artisankatha-$1:$sha"
  shift 2
  step "The $app's image"
  if docker buildx imagetools inspect "$name" >/dev/null 2>&1; then
    echo "Already pushed."
  else
    docker buildx inspect artisankatha >/dev/null 2>&1 ||
      docker buildx create --name artisankatha --driver docker-container
    docker buildx build --builder artisankatha --platform "$platforms" -f "apps/$app/Dockerfile" \
      --build-arg "GIT_SHA=$sha" "$@" -t "$name" --push .
  fi
  # GitHub's registry answers 401 to a stranger who asks for a private package, and 200 for a public
  # one. The storefront's image holds keys that next build wrote into it (ADR 0146).
  local answer
  answer="$(curl -s -o /dev/null -w '%{http_code}' "https://ghcr.io/token?scope=repository:sugchh/artisankatha-$app:pull")" || true
  [ "$answer" = 401 ] ||
    refuse "a stranger must get 401 for artisankatha-$app and got $answer: make the package private on GitHub"
}
# The Mac runs the backend's image too (compose.mac.yml), so it carries both chips. Only the server
# runs the storefront's, which holds production's addresses.
image backend linux/amd64,linux/arm64
# shellcheck disable=SC2046 # one word for each value, and none holds a space
image storefront linux/amd64 $(sed -n 's/^NEXT_PUBLIC_/--build-arg=&/p' deploy/build/production.env)

step "The server"
ssh artisankatha mkdir -p store
scp -q -r deploy/compose.prod.yml deploy/Caddyfile deploy/settings.sh deploy/switch.sh deploy/backup artisankatha:store/
ssh -t artisankatha sudo bash store/switch.sh "$sha"

step "The store, from outside"
node deploy/live.mjs
