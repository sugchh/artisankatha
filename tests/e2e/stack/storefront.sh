#!/bin/sh
# Starts the storefront that npm run check built, on the backend that backend.sh started.
# Playwright 1.65.1 runs this once the backend answers, but its docs let servers start at once.
# So the script waits up to 3 minutes until the backend takes the seed's key. A backend that
# doesn't take it, such as your own npm run dev on port 9000, stops the run here.
set -eu
cd "$(dirname "$0")/../../../apps/storefront"
waited=0
until [ -s "$KEY_FILE" ] && curl -sf -o /dev/null \
  -H "x-publishable-api-key: $(cat "$KEY_FILE")" "$MEDUSA_BACKEND_URL/store/regions"; do
  [ "$waited" -lt 180 ] || { echo "storefront.sh: no backend takes the key in $KEY_FILE" >&2; exit 1; }
  sleep 1
  waited=$((waited + 1))
done
MEDUSA_PUBLISHABLE_KEY=$(cat "$KEY_FILE")
export APP_ENV=development MEDUSA_PUBLISHABLE_KEY
# Sentry is the fake at FAKES, whatever your .env.local holds (ADR 0150).
: "${FAKES:?storefront.sh needs FAKES, the address of the fakes}"
SENTRY_DSN="$(printf '%s' "$FAKES" | sed 's|//|//public@|')/sentry/2"
export SENTRY_DSN
exec npx --no-install next start --hostname 127.0.0.1
