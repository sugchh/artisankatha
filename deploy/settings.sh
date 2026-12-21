#!/usr/bin/env bash
# bash settings.sh                 fills in what the store's settings lack, and asks for what only you have
# bash settings.sh <NAME>          asks for one again, such as a new key, or makes a new secret
# bash settings.sh <NAME> <value>  writes one, as switch.sh does
# bash settings.sh --lacking       names what only you have that it lacks, and writes nothing
# Writes the .env beside it, which Compose reads, for deploy alone (ADR 0148). It makes the store's
# own secrets here, so nobody ever sees one, never prints a value, and leaves a secret that is set as
# it is unless you name it. The values that are the same on every server it puts back each time.
# switch.sh runs it before each deploy, so a setting a later commit needs is asked for then, or
# named, with --lacking, when nobody is at a terminal to answer.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

refuse() {
  echo "settings: $1" >&2
  exit 1
}

# Every setting of .env.example, and how the server gets it:
#   is      this value, the same on every server
#   hex     a secret the store makes itself
#   base64  the same, as Next.js takes its key
#   ask     yours to type or paste, in the form given; shown as you type
#   secret  the same, never shown
#   later   none yet: the store runs without it
#   switch  switch.sh writes it
# then the form, as a regular expression, and where the value comes from.
table() {
  cat <<'TABLE'
COMPOSE_FILE|is|compose.prod.yml
IMAGE_TAG|switch
BACKEND_DIGEST|switch
STOREFRONT_DIGEST|switch
APP_ENV|is|production
POSTGRES_PASSWORD|hex
REDIS_PASSWORD|hex
JWT_SECRET|hex
COOKIE_SECRET|hex
REVALIDATE_SECRET|hex
OTP_HASH_SECRET|hex
ORDER_LINK_SECRET|hex
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY|base64
MEDUSA_PUBLISHABLE_KEY|switch
ORDER_ALERT_EMAIL|ask|^[^ ]+@[^ ]+\.[^ ]+$|the inbox each new order's alert goes to
S3_ENDPOINT|ask|^https://[0-9a-f]{32}\.r2\.cloudflarestorage\.com$|R2's S3 API address: https://<account id>.r2.cloudflarestorage.com
S3_BUCKET|is|artisankatha-media-prod
S3_ACCESS_KEY_ID|secret|^[0-9a-f]{32}$|R2's token for the photographs: its Access Key ID, 32 characters
S3_SECRET_ACCESS_KEY|secret|^[0-9a-f]{64}$|the same token's Secret Access Key, 64 characters
S3_FILE_URL|is|https://media.artisankatha.com
S3_REGION|is|auto
S3_PREFIX|is|pieces
SES_REGION|is|ap-south-1
SES_SENDER_EMAIL|is|orders@artisankatha.com
SES_ACCESS_KEY_ID|secret|^AKIA[A-Z0-9]{16}$|Amazon SES: the send-only user's Access key, 20 characters
SES_SECRET_ACCESS_KEY|secret|^[A-Za-z0-9/+]{40}$|the same key's Secret access key, 40 characters
GOOGLE_CLIENT_ID|ask|^[0-9a-z-]+\.apps\.googleusercontent\.com$|Google sign-in: the Client ID of the client for artisankatha.com
GOOGLE_CLIENT_SECRET|secret|^[^ ]{20,}$|the same client's Client secret
TURNSTILE_SECRET_KEY|secret|^0x[0-9A-Za-z_-]{20,}$|Turnstile: the Secret key of the widget for artisankatha.com
SHIPROCKET_EMAIL|ask|^[^ ]+@[^ ]+\.[^ ]+$|Shiprocket: the API user's email
SHIPROCKET_PASSWORD|secret|^.{6,}$|the same API user's password
SHIPROCKET_WEBHOOK_TOKEN|hex
SENTRY_DSN_BACKEND|secret|^https://[0-9a-f]{32}@o[0-9]+\.ingest\.([a-z]+\.)?sentry\.io/[0-9]+$|Sentry: the DSN of the project named backend
SENTRY_DSN_STOREFRONT|secret|^https://[0-9a-f]{32}@o[0-9]+\.ingest\.([a-z]+\.)?sentry\.io/[0-9]+$|Sentry: the DSN of the project named storefront
BACKUP_R2_BUCKET|is|artisankatha-backups
BACKUP_R2_ACCESS_KEY_ID|secret|^[0-9a-f]{32}$|R2's token for the backups: its Access Key ID, 32 characters
BACKUP_R2_SECRET_ACCESS_KEY|secret|^[0-9a-f]{64}$|the same token's Secret Access Key, 64 characters
BACKUP_S3_BUCKET|is|artisankatha-backups-mumbai
BACKUP_S3_ACCESS_KEY_ID|secret|^AKIA[A-Z0-9]{16}$|Amazon S3: the Access key of the user that can only add backups, 20 characters
BACKUP_S3_SECRET_ACCESS_KEY|secret|^[A-Za-z0-9/+]{40}$|the same key's Secret access key, 40 characters
BACKUP_HEARTBEAT_URL|secret|^https://[^ ]+$|HetrixTools: the address of the monitor "ArtisanKatha backups"
RAZORPAY_KEY_ID|later
RAZORPAY_KEY_SECRET|later
RAZORPAY_WEBHOOK_SECRET|later
TABLE
}

has() { grep -qs "^$1='[^']" .env; }

# put <NAME> <value>: in single quotes, where Compose reads a $ as a $. The new file takes the old
# one's place whole, so a stop in the middle leaves the old one.
put() {
  case "$2" in *"'"* | *\\ | *$'\n'*) refuse "$1 has a ' or a line break in it, or ends in \\, which Compose's .env can't hold: make another" ;; esac
  name="$1=" line="$1='$2'" awk '
    index($0, ENVIRON["name"]) == 1 { $0 = ENVIRON["line"]; found = 1 }
    { print }
    END { if (!found) print ENVIRON["line"] }
  ' .env >.env.new
  mv .env.new .env
}

# ask <NAME> <ask|secret> <form> <where from>: until what comes has the form. read drops the spaces
# a paste may bring round it.
ask() {
  local answer
  printf '\n%s\n  %s\n' "$1" "$4"
  while true; do
    printf '  > '
    if [ "$2" = secret ]; then
      read -rs answer || refuse "no more answers: run it again, and it goes on from $1"
      echo
    else
      read -r answer || refuse "no more answers: run it again, and it goes on from $1"
    fi
    if printf '%s' "$answer" | grep -Eq "$3"; then break; fi
    echo "  That has ${#answer} characters and isn't the form it should have. Paste it again."
  done
  put "$1" "$answer"
  echo "  Saved."
}

# --lacking names each setting only you have that the .env lacks, one a line, and writes nothing.
# switch.sh asks it first when nobody is at a terminal to answer.
if [ "${1:-}" = --lacking ]; then
  table | while IFS='|' read -r name how _; do
    case "$how" in ask | secret) has "$name" || echo "$name" ;; esac
  done
  exit
fi

[ -e .env ] || : >.env
chmod 600 .env

if [ $# -ge 1 ]; then
  row="$(table | grep "^$1|")" || refuse "the store has no setting $1"
  IFS='|' read -r name how form from <<<"$row"
  if [ $# = 2 ]; then
    put "$name" "$2"
  else
    case "$how" in
      ask | secret) ask "$name" "$how" "$form" "$from" ;;
      later) ask "$name" secret '^[^ ]+$' "from your password manager" ;;
      hex | base64)
        [ "$name" != POSTGRES_PASSWORD ] || refuse "Postgres keeps this one too, so a new one here would lock the store out of its database"
        put "$name" "$(openssl rand "-$how" 32)"
        echo "$name is new."
        ;;
      *) refuse "$name isn't yours to change here: its value is in this file's table, or switch.sh writes it" ;;
    esac
  fi
  exit
fi

# The table comes on a channel of its own, 3, so the answers can come from the terminal.
while IFS='|' read -r name how form from <&3; do
  case "$how" in
    is) grep -qxF "$name='$form'" .env || put "$name" "$form" ;;
    hex | base64) has "$name" || put "$name" "$(openssl rand "-$how" 32)" ;;
    ask | secret) has "$name" || ask "$name" "$how" "$form" "$from" ;;
  esac
done 3< <(table)
echo "The store has every setting it needs."
