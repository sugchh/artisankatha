#!/usr/bin/env bash
# bash deploy/backup/open.sh <dump> <key>
# Opens one encrypted dump on your Mac and says what it holds (ADR 0149): the test that a backup is
# one. <dump> is a .dump.age file from either provider, and <key> the file of either private key. It
# restores into a Postgres of its own, in memory and off the network, and leaves nothing behind.
set -euo pipefail

[ $# = 2 ] && [ -r "$1" ] && [ -r "$2" ] || {
  echo "open: give a dump and a key, both files you can read: open.sh <dump>.dump.age <key>" >&2
  exit 1
}
here="$(cd "$(dirname "$0")" && pwd)"
image="$(sed -n 's/^ *image: \(postgres:.*\)$/\1/p' "$here/../compose.prod.yml")"

# Data in memory needs no password and no port: only docker exec reaches it.
scratch="$(docker run --detach --rm --network none --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_USER=artisankatha -e POSTGRES_HOST_AUTH_METHOD=trust "$image")"
trap 'docker rm --force "$scratch" >/dev/null' EXIT
# Over TCP: the image's own setup runs a first server that listens on the socket alone.
until docker exec "$scratch" pg_isready -q -h 127.0.0.1 -U artisankatha; do
  docker inspect "$scratch" >/dev/null
  sleep 0.3
done

age --decrypt --identity "$2" "$1" |
  docker exec -i "$scratch" pg_restore -U artisankatha -d artisankatha --no-owner --exit-on-error
echo "This dump opens, and restores. It holds:"
docker exec -i "$scratch" psql -U artisankatha -X -At -F ': ' <"$here/holds.sql"
