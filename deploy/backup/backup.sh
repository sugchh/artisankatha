#!/usr/bin/env bash
# bash backup/backup.sh
# Puts an encrypted dump of the store's database with two providers, Cloudflare R2 and Amazon S3 in
# Mumbai, and copies the new photographs from R2 to Mumbai (ADR 0149). The server runs it every
# night, and before it deploys a commit that has never run healthy there (ADR 0153). On the Mac, run
# it from deploy/ with COMPOSE_FILE naming both Compose files (README.md).
#
# Nothing here can open a dump again: it is encrypted to the two public keys of keys.txt, whose
# private halves are never on the server. And nothing here can take one away: R2's lock rules and S3's
# Object Lock refuse it, whoever holds this server.
set -euo pipefail
cd "$(dirname "$0")/.."

refuse() {
  echo "backup: $1" >&2
  exit 1
}
for tool in age rclone curl; do
  command -v "$tool" >/dev/null || refuse "$tool is missing: host/setup.sh installs it on the server, and brew install $tool on a Mac"
done

# Compose reads the .env, so each value is the one the containers would get.
settings="$(docker compose config --environment)"
setting() {
  local value
  value="$(sed -n "s/^$1=//p" <<<"$settings")"
  [ -n "$value" ] || refuse "$1 has no value in the .env"
  printf '%s' "$value"
}

# remote <NAME> <its keys' settings> <option>…: tells rclone of one place, in the environment, so a
# key is on no command line and in no file but the .env.
#
# No token here may look at a bucket's own settings, and Mumbai's may not read a file back, so rclone
# tries neither. Each upload carries its checksum, and the provider refuses a file that doesn't match.
export RCLONE_CONFIG="" RCLONE_S3_NO_CHECK_BUCKET=true RCLONE_S3_NO_HEAD=true
remote() {
  local at="RCLONE_CONFIG_$1" id secret option
  id="$(setting "$2_ACCESS_KEY_ID")"
  secret="$(setting "$2_SECRET_ACCESS_KEY")"
  shift 2
  export "${at}_TYPE=s3" "${at}_ACCESS_KEY_ID=$id" "${at}_SECRET_ACCESS_KEY=$secret"
  for option; do export "${at}_$option"; done
}
endpoint="$(setting S3_ENDPOINT)"
remote PHOTOGRAPHS S3 PROVIDER=Cloudflare "ENDPOINT=$endpoint"
remote R2 BACKUP_R2 PROVIDER=Cloudflare "ENDPOINT=$endpoint"
remote MUMBAI BACKUP_S3 PROVIDER=AWS REGION=ap-south-1
bucket="$(setting S3_BUCKET)"
folder="$(setting S3_PREFIX)"
photographs="photographs:$bucket/$folder"
r2="r2:$(setting BACKUP_R2_BUCKET)"
mumbai="mumbai:$(setting BACKUP_S3_BUCKET)"

# The plain dump is never a file: it goes from Postgres through age, and the disk gets what age
# wrote. pipefail stops here if either fails.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
name="$(date -u +%Y-%m-%dT%H%M%SZ).dump.age"
docker compose exec -T postgres pg_dump -U artisankatha -Fc --no-owner --no-acl artisankatha </dev/null |
  age -R backup/keys.txt >"$work/$name" || refuse "no dump: the reason is above"

# The month's first whole backup is kept for years as well. This server's own note says whether there
# was one, since anyone who had its keys could have put a file at the providers.
folders="dumps"
[ "$(head -c 7 last-backup 2>/dev/null)" = "${name:0:7}" ] || folders="dumps monthly"
# keep <place>: puts the dump there.
keep() {
  local folder
  for folder in $folders; do
    rclone copyto --no-check-dest "$work/$name" "$1/$folder/$name" || return 1
  done
  echo "$name is in $1"
}

# One provider's bad day never keeps the dump from the other.
failed=""
keep "$r2" || failed+=" $r2"
keep "$mumbai" || failed+=" $mumbai"
# A photograph's name is never used twice, so one that is there already is the same photograph. Only
# photographs: Admin's exports land in the same bucket, and they hold customers' details.
rclone copy --ignore-existing --include '*.{jpg,jpeg,png,webp}' "$photographs" "$mumbai/photographs" &&
  echo "Every photograph is in $mumbai" || failed+=" $mumbai/photographs"
[ -z "$failed" ] || refuse "not everything was copied. What failed, with the reason above:$failed"

echo "$name" >last-backup
# HetrixTools emails the operator when a night passes without this call, so a call that fails is an
# alarm already, and the backup is whole without it.
heartbeat="$(sed -n 's/^BACKUP_HEARTBEAT_URL=//p' <<<"$settings")"
if [ -n "$heartbeat" ]; then
  curl -fsS -m 30 --retry 3 -o /dev/null --config - <<<"url = \"$heartbeat\"" ||
    echo "The backup is whole, but HetrixTools didn't take the call" >&2
fi
