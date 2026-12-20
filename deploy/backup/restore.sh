#!/usr/bin/env bash
# bash backup/restore.sh <dump>   puts an opened dump in the place of the store's database
# bash backup/restore.sh back     puts back what the last restore replaced
# On the server, run it through sudo; on the Mac, from deploy/ with COMPOSE_FILE naming both Compose
# files (ADR 0149, README.md).
#
# The dump goes into a database of its own beside the store's, while the store runs, so one that
# doesn't restore changes nothing. Only after you have read what each holds, and typed restore, do
# the two change places. The one replaced stays until you delete it (README.md).
set -euo pipefail

STORE=/srv/artisankatha/production
step() { printf '\n== %s\n' "$1"; }
refuse() {
  printf '\nrestore: %s\n' "$1" >&2
  exit 1
}
[ $# = 1 ] || refuse "give the opened dump, or the word back"
dump="$1"
if [ "$dump" != back ]; then
  [ -r "$dump" ] || refuse "$dump is no file you can read"
  dump="$(realpath "$dump")"
fi

# deploy runs the store, so root hands it the dump. An opened dump holds customers' details, so both
# copies go at the end, however it ends.
if [ "$(id -u)" = 0 ]; then
  handed=back
  if [ "$dump" != back ]; then
    handed="$STORE/backup/opened.dump"
    trap 'rm -f "$handed" "$dump"' EXIT
    install -m 600 -o deploy -g deploy "$dump" "$handed"
  fi
  setpriv --reuid=deploy --regid=deploy --init-groups \
    env -i HOME=/home/deploy USER=deploy PATH="$PATH" TERM="${TERM:-dumb}" bash "$STORE/backup/restore.sh" "$handed"
  exit
fi

cd "$(dirname "$0")/.."
# Compose says nothing but its errors.
export COMPOSE_PROGRESS=quiet
# sql <database>: runs the SQL on its input, and stops at the first error.
sql() {
  PGOPTIONS="--client-min-messages=warning" docker compose exec -T -e PGOPTIONS postgres \
    psql -U artisankatha -X -qAt -F ': ' -v ON_ERROR_STOP=1 -d "$1"
}

# However this ends, a dump that didn't get the store's place goes again, and a store that stands
# still says so, with the way on.
state=running
ending() {
  case "$state" in
    stopped) echo "The store is stopped, and has what it had. To start it, as deploy: docker compose up -d --wait" ;;
    changed) echo "The store is stopped. $way_on" ;;
  esac >&2
  case "$state" in
    loaded | stopped) [ "$dump" = back ] || sql postgres <<<"drop database if exists $new" ;;
  esac
}
trap ending EXIT

if [ "$dump" = back ]; then
  new=artisankatha_before replaced=artisankatha_restored
  way_on="It has its old database again. As deploy: docker compose run --rm migrate, then docker compose up -d --wait"
else
  new=artisankatha_restored replaced=artisankatha_before
  way_on="To put back what it had: restore.sh back, run as you ran this"
  kept="$(sql postgres <<<"select 1 from pg_database where datname = '$replaced'")"
  # After a restore that stopped halfway, this is the one copy of the store's newest work.
  [ -z "$kept" ] || refuse "what the last restore replaced is still here, as $replaced. Put it back with restore.sh back, or delete it once you are sure you don't need it (README.md)"
  step "The dump goes into a database beside the store's"
  sql postgres <<<"drop database if exists $new"
  sql postgres <<<"create database $new"
  state=loaded
  docker compose exec -T postgres pg_restore -U artisankatha -d "$new" --no-owner --exit-on-error <"$dump" ||
    refuse "this dump doesn't restore, so nothing has changed"
fi

step "The store has now"
sql artisankatha <backup/holds.sql
step "It would have"
sql "$new" <backup/holds.sql || refuse "there is no $new to put in its place"
printf '\nWhat the store has now and would not have is gone from the shop after this.\nType restore to go on: '
read -r answer || answer=""
[ "$answer" = restore ] || refuse "nothing has changed"

step "The store stops, and the two databases change places"
state=stopped
# The storefront's container goes whole, and with it every page it keeps.
docker compose rm --stop --force storefront backend
sql postgres <<SQL
drop database if exists $replaced;
begin;
alter database artisankatha rename to $replaced;
alter database $new rename to artisankatha;
commit;
SQL
state=changed
# Redis holds what Medusa read from the old database, and jobs about it.
docker compose exec -T redis redis-cli flushall </dev/null >/dev/null
# The storefront's key is in the database, so on a new server a dump brings another.
key="$(sql artisankatha <<<"select token from api_key where type = 'publishable' and revoked_at is null order by created_at limit 1")"
[[ "$key" =~ ^pk_[A-Za-z0-9]+$ ]] || refuse "this database has no publishable key of the store's form"
bash settings.sh MEDUSA_PUBLISHABLE_KEY "$key"

step "The store starts"
# An older dump lacks what later commits added to the database.
log="$(docker compose run --rm -T migrate </dev/null 2>&1)" || {
  tail -20 <<<"$log" | sed 's/\\n/\n/g' >&2
  refuse "the database's changes stopped"
}
docker compose up -d --wait storefront
docker compose up -d --wait --force-recreate --no-deps caddy
state=running
echo "The store runs. What it had before waits beside it, as $replaced."
[ "$dump" = back ] || echo "To bring that back: restore.sh back, run as you ran this."
