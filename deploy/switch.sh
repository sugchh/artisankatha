#!/usr/bin/env bash
# sudo bash switch.sh <git SHA> [<backend's digest> <storefront's digest>]
# Switches this server to one commit of the store, a newer one or one it ran before (ADR 0148). On
# your Mac, deploy.sh copies it here with the project's files and runs it. Each part runs only when
# the one before it worked, and it is safe to run again after a stop.
#
# A release gives the digests of its two images, and the server pulls each image by its digest
# (ADR 0153). They stay beside the commit's files, so the SHA alone, as when going back by hand,
# runs the same images. A commit with none, as deploy.sh left it, runs by its tag.
#
# The .env names the commit that runs, with its digests, and takes the new one last: until then a
# restart of the server brings the old one back.
set -euo pipefail

STORE=/srv/artisankatha/production
step() { printf '\n== %s\n' "$1"; }
refuse() {
  printf '\nswitch: %s\n' "$1" >&2
  exit 1
}

# The commit's whole SHA, then the digests of its backend's and its storefront's images, or the SHA
# alone. Root gives deploy's half a second word, dump, for files that came from outside.
sha="${1:-}" backend="" storefront=""
digest='^sha256:[0-9a-f]{64}$'
words="give the commit's whole SHA, 40 characters, then its backend's and its storefront's digests, sha256:… each, or the SHA alone for a commit this server has"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || refuse "$words"
case $# in
  1) ;;
  2) [ "$2" = dump ] && [ "$(id -u)" != 0 ] || refuse "$words" ;;
  3)
    [[ "$2" =~ $digest && "$3" =~ $digest ]] || refuse "$words"
    backend="$2" storefront="$3"
    ;;
  *) refuse "$words" ;;
esac

# Root puts the files in place and has the server start the store. Everything else is deploy's.
if [ "$(id -u)" = 0 ]; then
  here="$(cd "$(dirname "$0")" && pwd)"
  files="$STORE/commits/$sha"
  dump=""
  if [ "$here" != "$STORE" ]; then
    mkdir -p "$files"
    cp "$here/compose.prod.yml" "$here/Caddyfile" "$files/"
    cp "$here/settings.sh" "$here/switch.sh" "$STORE/"
    install -d -o deploy -g deploy "$STORE/backup"
    cp "$here"/backup/* "$STORE/backup/"
    # A commit that came from the Mac may change the database. One that is here already has.
    dump=dump
  fi
  # Each commit runs with its own two files, so going back brings back the old ones.
  [ -d "$files" ] || refuse "this server has no files of that commit: ls -t $STORE/commits lists the ones it has"
  cp "$files/compose.prod.yml" "$files/Caddyfile" "$STORE/"
  # A release's digests stay beside its files, where deploy's half reads them.
  [ -z "$backend" ] || echo "$backend $storefront" >"$files/digests"
  # setpriv keeps the terminal, so settings.sh can ask and Ctrl-C reaches what runs.
  setpriv --reuid=deploy --regid=deploy --init-groups \
    env -i HOME=/home/deploy USER=deploy PATH="$PATH" TERM="${TERM:-dumb}" bash "$STORE/switch.sh" "$sha" $dump
  systemctl enable --quiet --now artisankatha-production artisankatha-backup.timer
  exit
fi

cd "$STORE"
# Given the SHA alone, the commit runs by the digests its release left, or by its tag with none.
if [ -z "$backend" ] && [ -e "commits/$sha/digests" ]; then
  read -r backend storefront <"commits/$sha/digests"
fi
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
# one_shot <service> [<command>…]: runs a container once, with nothing on its input. What it says
# goes to the log, which shows when it fails.
one_shot() { docker compose run --rm -T "$@" </dev/null >"$log" 2>&1; }
failed() {
  # Medusa writes one JSON line for each message, with its line breaks written out.
  tail -20 "$log" | sed 's/\\n/\n/g' >&2
  refuse "$1"
}

# name_commit: the .env names the commit, with its digests, or with none for one that runs by its
# tag. The commit goes last.
name_commit() {
  bash settings.sh BACKEND_DIGEST "$backend"
  bash settings.sh STOREFRONT_DIGEST "$storefront"
  bash settings.sh IMAGE_TAG "$sha"
}

# same <service> <digest>: the image Docker has for the service is the one its release pushed.
same() {
  local digests
  digests="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' \
    "$(docker compose config --images "$1")")" || true
  grep -qx ".*@$2" <<<"$digests" || refuse "the $1's image isn't $2, the one its release pushed, so nothing has changed"
}

step "The settings"
bash settings.sh
before="$(sed -n "s/^IMAGE_TAG='\(.*\)'$/\1/p" .env)"
# The first deploy has no commit to go back to, and Compose runs no command here without a name.
[ -n "$before" ] || name_commit
[ "$before" != "$sha" ] || before=""
# Compose takes these over the .env's own until the store runs. An empty digest keeps the one before
# off this commit's tag.
export IMAGE_TAG="$sha" BACKEND_DIGEST="$backend" STOREFRONT_DIGEST="$storefront"

# Before the first deploy there is no database. Its volume says so, and not its container, which a
# stopped store may not have.
database="$(docker volume ls --quiet --filter name=artisankatha-production_postgres-data)"
if [ "${2:-}" = dump ] && [ -n "$database" ]; then
  step "A dump of the database, before anything changes"
  bash backup/backup.sh ||
    refuse "no whole backup, so nothing has changed. To deploy without one: sudo bash $STORE/switch.sh $sha"
fi

step "The images of $sha"
# The images of the last two weeks stay, and so do the running ones, so going back pulls nothing.
docker image prune --all --force --filter until=336h >/dev/null
docker compose --profile migrate pull --quiet --policy missing
# Pulled by their digests, so a tag moved since the release changes nothing. The migrations run the
# backend's image.
if [ -n "$backend" ]; then
  same backend "$backend"
  same storefront "$storefront"
fi
one_shot --no-deps caddy caddy validate --config /etc/caddy/Caddyfile ||
  failed "Caddy refuses the Caddyfile, so nothing has changed"

step "The database's changes"
one_shot migrate || failed "the database's changes stopped, so the store still runs as it did"

if ! grep -q "^MEDUSA_PUBLISHABLE_KEY='pk_" .env; then
  step "The store's first setup"
  if ! one_shot migrate npx --no-install medusa exec ./src/scripts/setup-store.js; then
    # Admin alone: the shop stays closed until the store is set up, with ordering paused.
    docker compose up -d --wait backend
    docker compose up -d --no-deps caddy
    grep -o 'Production has no warehouse[^"\\]*\|The warehouse [^"\\]* has [^"\\]*' "$log" | head -1 ||
      failed "the store's setup stopped"
    refuse "Admin is open, and the shop is not yet. Do what the line above says, then deploy again."
  fi
  key="$(grep -o 'pk_[A-Za-z0-9]*' "$log" | tail -1)" || failed "setup-store gave no publishable key"
  bash settings.sh MEDUSA_PUBLISHABLE_KEY "$key"
  echo "Set up, with ordering paused."
fi

step "The store"
back="${before:+ To go back: sudo bash $STORE/switch.sh $before}"
docker compose up -d --wait storefront ||
  refuse "a container isn't healthy: docker compose ps names it, and its log says why.$back"
# A new Caddy each time: it reads the new Caddyfile as it starts, and the old one may count as
# unhealthy from the time the shop was away.
docker compose up -d --wait --force-recreate --no-deps caddy ||
  refuse "Caddy isn't healthy: docker compose logs caddy says why.$back"
name_commit
echo "This server runs $sha${before:+, and ran $before before}."
