#!/usr/bin/env bash
# sudo bash switch.sh <git SHA>
# Switches this server to one commit of the store, a newer one or one it ran before (ADR 0148). On
# your Mac, deploy.sh copies it here with the project's files and runs it. Each part runs only when
# the one before it worked, and it is safe to run again after a stop.
#
# The .env names the commit that runs, and takes the new one last: until then a restart of the
# server brings the old one back.
set -euo pipefail

STORE=/srv/artisankatha/production
step() { printf '\n== %s\n' "$1"; }
refuse() {
  printf '\nswitch: %s\n' "$1" >&2
  exit 1
}

sha="${1:-}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || refuse "give the commit's whole SHA, 40 characters: git rev-parse HEAD"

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
  # setpriv keeps the terminal, so settings.sh can ask and Ctrl-C reaches what runs.
  setpriv --reuid=deploy --regid=deploy --init-groups \
    env -i HOME=/home/deploy USER=deploy PATH="$PATH" TERM="${TERM:-dumb}" bash "$STORE/switch.sh" "$sha" $dump
  systemctl enable --quiet --now artisankatha-production artisankatha-backup.timer
  exit
fi

cd "$STORE"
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

step "The settings"
bash settings.sh
before="$(sed -n "s/^IMAGE_TAG='\(.*\)'$/\1/p" .env)"
# The first deploy has no commit to go back to, and Compose runs no command here without a name.
[ -n "$before" ] || bash settings.sh IMAGE_TAG "$sha"
[ "$before" != "$sha" ] || before=""
# Compose takes this over the .env's own until the store runs.
export IMAGE_TAG="$sha"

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
bash settings.sh IMAGE_TAG "$sha"
echo "This server runs $sha${before:+, and ran $before before}."
