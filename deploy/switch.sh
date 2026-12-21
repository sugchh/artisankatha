#!/usr/bin/env bash
# sudo bash switch.sh <git SHA> [<backend's digest> <storefront's digest> | no-backup]
# Switches this server to one commit of the store, a newer one or one it ran before (ADR 0148). A
# release's deploy runs it from the commit's deploy image, through release's program
# (host/usr/local/sbin/artisankatha-release), and you run it by hand to go back. Each part runs only
# when the one before it worked, and it is safe to run again after a stop.
#
# A release gives the digests of its two images, and the server pulls each image by its digest
# (ADR 0153). They stay beside the commit's files, so the SHA alone, as when going back by hand,
# runs the same images. A commit with none, as the Mac's deploy command left it, runs by its tag.
#
# The .env names the commit that runs, with its digests, and takes the new one last, and the folder
# holds that commit's compose.prod.yml and Caddyfile until the new one's containers start: until
# then a restart of the server brings the old one back as it was.
#
# A deploy looks after itself (ADR 0153). A commit that has never run healthy here gets a whole
# backup first. When a container isn't healthy, the commit before starts again by itself. With no
# terminal, as when GitHub deploys a release, it asks for nothing: a setting only you have stops it
# before anything changes, and a failed step's log stays in the server's journal.
set -euo pipefail

STORE=/srv/artisankatha/production
step() { printf '\n== %s\n' "$1"; }
refuse() {
  printf '\nswitch: %s\n' "$1" >&2
  exit 1
}

# The commit, and its release's two digests, each taken only in its one form.
sha="${1:-}" backend="" storefront=""
whole_sha='^[0-9a-f]{40}$' digest='^sha256:[0-9a-f]{64}$'

# Root puts the files in place and has the server start the store. Everything else is deploy's.
if [ "$(id -u)" = 0 ]; then
  # Root's words, which release's program gives or you type: the commit's whole SHA, then the
  # digests of its backend's and its storefront's images, or the SHA alone. By hand, the SHA and
  # no-backup deploy an urgent fix when the backup fails.
  usage="give the commit's whole SHA, 40 characters, then its backend's and its storefront's digests, sha256:… each; or the SHA alone for a commit this server has, with no-backup after it to deploy an urgent fix without a backup"
  [[ "$sha" =~ $whole_sha ]] || refuse "$usage"
  # Deploy's half backs up a commit new to the server first, even when its files are here from a
  # deploy that stopped. Only an urgent fix by hand goes without.
  dump=dump
  case $# in
    1) ;;
    2) if [ "$2" = no-backup ]; then dump=""; else refuse "$usage"; fi ;;
    3)
      [[ "$2" =~ $digest && "$3" =~ $digest ]] || refuse "$usage"
      backend="$2" storefront="$3"
      ;;
    *) refuse "$usage" ;;
  esac
  # One switch at a time, whoever starts it: a deploy, or you by hand. One that comes while another
  # runs, as a deploy tried again after its connection dropped would, waits for it, a quarter of an
  # hour at most, before it changes anything. The lock goes with the last process of the switch that
  # holds it, even one that stops halfway.
  exec 9>>"$STORE/switch.lock"
  if ! flock --nonblock 9; then
    printf '\n== %s\n' "Another switch runs on this server: this one waits up to 15 minutes for it to end"
    flock --timeout 900 9 ||
      refuse "another switch still runs on this server after 15 minutes, so this one has changed nothing. A deploy's lines are in the server's journal: sudo journalctl -t artisankatha-release -e"
  fi
  here="$(cd "$(dirname "$0")" && pwd)"
  files="$STORE/commits/$sha"
  # Root writes into the store's folder, which is deploy's, and follows what deploy left there, a
  # link too. It trusts deploy no further than the server does already: deploy is in the docker
  # group, which is as good as root (ADR 0147). Narrow what deploy may do, and this must change too.
  if [ "$here" != "$STORE" ]; then
    mkdir -p "$files"
    cp "$here/compose.prod.yml" "$here/Caddyfile" "$files/"
    cp "$here/settings.sh" "$here/switch.sh" "$STORE/"
    install -d -o deploy -g deploy "$STORE/backup"
    cp "$here"/backup/* "$STORE/backup/"
  fi
  # Each commit runs with its own two files, which deploy's half puts in place, so going back brings
  # back the old ones.
  [ -d "$files" ] || refuse "this server has no files of that commit: ls -t $STORE/commits lists the ones it has"
  # A release's digests stay beside its files, where deploy's half reads them.
  [ -z "$backend" ] || echo "$backend $storefront" >"$files/digests"
  # With no terminal nobody can answer, as when GitHub deploys a release (ADR 0153): deploy's half
  # then asks for nothing, and keeps a failed step's log on the server.
  no_terminal=""
  [ -t 0 ] || no_terminal=1
  # setpriv keeps the terminal, so settings.sh can ask and Ctrl-C reaches what runs.
  setpriv --reuid=deploy --regid=deploy --init-groups \
    env -i HOME=/home/deploy USER=deploy PATH="$PATH" TERM="${TERM:-dumb}" NO_TERMINAL="$no_terminal" \
    bash "$STORE/switch.sh" "$sha" $dump
  systemctl enable --quiet --now artisankatha-production artisankatha-backup.timer
  exit
fi

# Deploy's words, which root's half alone gives: the SHA, and dump to back up a commit new to the
# server.
# shellcheck disable=SC2015 # Either that fails refuses.
[[ "$sha" =~ $whole_sha ]] && { [ $# = 1 ] || { [ $# = 2 ] && [ "$2" = dump ]; }; } ||
  refuse "deploy's half takes the commit's whole SHA, and dump after it for a backup, from root's half alone"
dump="${2:-}"

cd "$STORE"
# digests_of <commit>: the digests of its two images, "<backend> <storefront>", as its release left
# them beside its files, or nothing for a commit that runs by its tag. Anything else is refused.
digests_of() {
  local file="commits/$1/digests" backend storefront more
  [ -e "$file" ] || return 0
  read -r backend storefront more <"$file" || true
  [[ "$backend" =~ $digest && "$storefront" =~ $digest && -z "$more" ]] ||
    refuse "$STORE/$file holds something other than its release's two digests, sha256:… each"
  echo "$backend $storefront"
}
# The commit runs by the digests its release left, or by its tag with none.
kept="$(digests_of "$sha")" || exit
read -r backend storefront <<<"$kept"
# put_in_place <commit>: the store runs from the commit's own compose.prod.yml and Caddyfile. -f
# replaces the copies root's half once put there.
put_in_place() { cp -f "commits/$1/compose.prod.yml" "commits/$1/Caddyfile" .; }
# Until a container of the new commit starts, a stop puts back the files of the commit that runs,
# so the server is as it was, and a restart of it brings that commit back.
restore=""
log="$(mktemp)"
leave() {
  rm -f "$log"
  [ -z "$restore" ] || put_in_place "$restore" ||
    echo "switch: $restore's files are not back in place: copy them from $STORE/commits/$restore" >&2
}
trap leave EXIT
# one_shot <service> [<command>…]: runs a container once, with nothing on its input. What it says
# goes to the log, whose end shows when it fails. With no terminal it goes to the server's journal
# instead: a run's log on GitHub is public, and a database's error can hold its password.
one_shot() { docker compose run --rm -T "$@" </dev/null >"$log" 2>&1; }
# failed <what stopped> [<what to do>]: the end of the log, then the refusal, with what to do last.
failed() {
  local next="${2:+
$2}"
  # Medusa writes one JSON line for each message, with its line breaks written out.
  if [ -z "${NO_TERMINAL:-}" ]; then
    tail -20 "$log" | sed 's/\\n/\n/g' >&2
    refuse "$1$next"
  fi
  # The refusal comes whatever the journal does.
  tail -20 "$log" | sed 's/\\n/\n/g' | systemd-cat -t artisankatha-switch || true
  refuse "$1. The end of its log is in the server's journal: sudo journalctl -t artisankatha-switch -e$next"
}

# name_commit: the .env names the commit, with its digests, or with none for one that runs by its
# tag. The commit goes last.
name_commit() {
  bash settings.sh BACKEND_DIGEST "$backend"
  bash settings.sh STOREFRONT_DIGEST "$storefront"
  bash settings.sh IMAGE_TAG "$sha"
}

# check_digest <service> <digest>: the image Docker has for the service is the one its release
# pushed. Compose names the images of the services it depends on too, in no fixed order, so only
# the service's own is asked about.
check_digest() {
  local image digests
  image="$(docker compose config --images "$1" | grep -F "/artisankatha-$1:")" || true
  digests="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image")" ||
    true
  grep -qx ".*@$2" <<<"$digests" || refuse "the $1's image isn't $2, the one its release pushed, so nothing has changed"
}

step "The settings"
# With nobody to answer, a setting only the operator has stops the deploy before anything changes.
if [ -n "${NO_TERMINAL:-}" ]; then
  lacking="$(bash settings.sh --lacking)"
  [ -z "$lacking" ] || refuse "the server lacks settings only you have, so nothing has changed. Set each as ops on the server, then deploy again:
$(sed "s|^|  sudo -u deploy bash $STORE/settings.sh |" <<<"$lacking")"
fi
bash settings.sh
before="$(sed -n "s/^IMAGE_TAG='\(.*\)'$/\1/p" .env)"
# The first deploy names its commit early, and first-deploy stays until a deploy runs healthy: till
# then the commit the .env names has never run.
[ ! -e first-deploy ] || before=""
# A commit new to the server has never run healthy here: ran lists each one that has, and the one
# the .env names counts too, since the Mac's deploy command kept no list.
new=""
[ "$sha" = "$before" ] || grep -sqxF "$sha" ran || new=yes
# The first deploy has no commit to go back to, and Compose runs no command here without a name.
if [ -z "$before" ]; then
  : >first-deploy
  name_commit
fi
[ "$before" != "$sha" ] || before=""
[ -z "$before" ] || [ ! -e "commits/$before/compose.prod.yml" ] || restore="$before"
# Compose takes these over the .env's own until the store runs. An empty digest keeps the one before
# off this commit's tag.
export IMAGE_TAG="$sha" BACKEND_DIGEST="$backend" STOREFRONT_DIGEST="$storefront"

# Before the first deploy there is no database. Its volume says so, and not its container, which a
# stopped store may not have. Compose makes the volume, empty, for the first one-shot, and it holds
# none until Postgres writes its PG_VERSION there: only Postgres's image saying so skips the backup.
database="$(docker volume ls --quiet --filter name=artisankatha-production_postgres-data)"
never_set_up() {
  one_shot --no-deps --entrypoint sh postgres -c '[ -e /var/lib/postgresql/data/PG_VERSION ] || echo empty' &&
    grep -qx empty "$log"
}
if [ -n "$dump" ] && [ -n "$new" ] && [ -n "$database" ] && ! never_set_up; then
  step "A dump of the database, before anything changes"
  urgent="To deploy an urgent fix without one: sudo bash $STORE/switch.sh $sha no-backup"
  # In a terminal you watch it as it goes. With none its lines stay on the server, like a failed
  # step's: a provider's refusal can name its bucket and the account's address.
  if [ -z "${NO_TERMINAL:-}" ]; then
    bash backup/backup.sh || refuse "no whole backup, so nothing has changed. $urgent"
  else
    bash backup/backup.sh >"$log" 2>&1 || failed "no whole backup, so nothing has changed" "$urgent"
  fi
fi

step "The images of $sha"
put_in_place "$sha"
# The images of the last two weeks stay, and so do the running ones, so going back pulls nothing.
docker image prune --all --force --filter until=336h >/dev/null
docker compose --profile migrate pull --quiet --policy missing
# Pulled by their digests, so a tag moved since the release changes nothing. The migrations run the
# backend's image.
if [ -n "$backend" ]; then
  check_digest backend "$backend"
  check_digest storefront "$storefront"
fi
one_shot --no-deps caddy caddy validate --config /etc/caddy/Caddyfile ||
  failed "Caddy refuses the Caddyfile, so nothing has changed"

step "The database's changes"
one_shot migrate || failed "the database's changes stopped, so the store still runs as it did"

if ! grep -q "^MEDUSA_PUBLISHABLE_KEY='pk_" .env; then
  step "The store's first setup"
  if ! one_shot migrate npx --no-install medusa exec ./src/scripts/setup-store.js; then
    # Admin alone: the shop stays closed until the store is set up, with ordering paused.
    restore=""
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

shop() { docker compose up -d --wait storefront; }
# A new Caddy each time: it reads the commit's Caddyfile as it starts, and the old one may count as
# unhealthy from the time the shop was away.
edge() { docker compose up -d --wait --force-recreate --no-deps caddy; }

# go_back <why on a first deploy> <service>…: one of these isn't healthy. The commit before starts
# again with its own files and digests, as going back by hand would start it, and the switch fails,
# naming both commits and the container. The .env names the one before still. The new commit's
# migrations stay, since a migration only ever adds what the commit before can live with (ADR 0148).
go_back() {
  [ -n "$before" ] || refuse "$1"
  shift
  local container
  container="$(docker compose ps --all --format '{{.Name}} {{.Health}}' "$@" |
    awk '$2 != "healthy" { print $1; exit }')" || true
  step "Back to $before"
  put_in_place "$before"
  kept="$(digests_of "$before")" || exit
  IMAGE_TAG="$before"
  read -r BACKEND_DIGEST STOREFRONT_DIGEST <<<"$kept"
  # shellcheck disable=SC2015 # Either that fails refuses.
  shop && edge || refuse "${container:-a container} isn't healthy on $sha, and $before, the commit before, didn't come back healthy either: docker compose ps names what isn't"
  refuse "${container:-a container} isn't healthy on $sha, so this server runs $before again, the commit before.${container:+ Its log says why: sudo journalctl -t $container -e}"
}

step "The store"
restore=""
shop || go_back "a container isn't healthy: docker compose ps names it, and its log says why." backend storefront
edge || go_back "Caddy isn't healthy: docker compose logs caddy says why." caddy
name_commit
rm -f first-deploy
# Each ran here, so going back to either takes no backup.
for commit in $before "$sha"; do grep -sqxF "$commit" ran || echo "$commit" >>ran; done
echo "This server runs $sha${before:+, and ran $before before}."
