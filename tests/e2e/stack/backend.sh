#!/bin/sh
# Starts the backend for the browser tests. Playwright runs this, waits until /health answers,
# and stops it after the tests (playwright.config.ts). Your own database stays as it is: the
# tests get artisankatha_e2e on compose.yaml's Postgres, made empty at each run. Every value
# this script doesn't set comes from your .env.
set -eu
cd "$(dirname "$0")/../../../apps/backend"
export APP_ENV=development NODE_ENV=development
# Photographs, the seed's included, go to the backend's own folder, whatever R2's settings in your
# .env say: no test writes to a real bucket (ADR 0115).
export FILE_STORAGE=local
# Razorpay is the fake at FAKES (tests/fakes, ADR 0118), with keys of its own, whatever your .env
# holds: no test reaches Razorpay. Production refuses all four values.
: "${FAKES:?backend.sh needs FAKES, the address of the fakes}"
export RAZORPAY_API_BASE_URL="$FAKES/razorpay"
export RAZORPAY_KEY_ID=rzp_test_Fake
export RAZORPAY_KEY_SECRET=fake-key-secret-not-for-production
export RAZORPAY_WEBHOOK_SECRET=fake-webhook-secret-not-for-production
# Shiprocket is the fake at FAKES too, with an API user and a webhook token of its own: no test
# reaches Shiprocket, and the fake answers by the delivery PIN code. A courier event a test posts
# carries the token (ADR 0143). Production refuses the address, the password and the token.
export SHIPROCKET_API_BASE_URL="$FAKES/shiprocket"
export SHIPROCKET_EMAIL=api-user@example.com
export SHIPROCKET_PASSWORD=fake-password-not-for-production
export SHIPROCKET_WEBHOOK_TOKEN=fake-shiprocket-courier-token-not-for-production
# SES is the fake at FAKES too, with a key of its own, whatever your .env holds: no test sends a real
# email (ADR 0127). Production refuses the address and the marked secret.
export SES_API_BASE_URL="$FAKES/ses"
# Google is the fake at FAKES too, with a client of its own, whatever your .env holds: no test
# reaches Google. Medusa's provider calls Google at fixed addresses, so google.mjs, preloaded into
# the backend below and nowhere else, sends those two calls to the fake (ADR 0134).
export GOOGLE_CLIENT_ID=000000000000-fake-not-for-production.apps.googleusercontent.com
export GOOGLE_CLIENT_SECRET=fake-client-secret-not-for-production
# Cloudflare's security check is the fake at FAKES too, under Cloudflare's always-pass test secret,
# which it vouches for any token under, whatever your .env holds: no test reaches Cloudflare (ADR
# 0135). Production refuses both values.
export TURNSTILE_API_BASE_URL="$FAKES/cloudflare"
export TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
export SES_REGION=ap-south-1
export SES_SENDER_EMAIL=orders@artisankatha.test
export SES_ACCESS_KEY_ID=fake-access-key-id-not-for-production
export SES_SECRET_ACCESS_KEY=fake-secret-access-key-not-for-production
# Each new order's alert goes to an inbox of the tests' own at the fake SES, whatever your .env
# holds (ADR 0139).
export ORDER_ALERT_EMAIL=new-orders@artisankatha.test
# The order link's token is signed under a key of the tests' own, whatever your .env holds: the
# order link's journey (order/order.spec.ts) opens the link an order's confirmation at the fake SES
# carries (ADR 0145). Production refuses it.
export ORDER_LINK_SECRET=fake-order-link-secret-not-for-production
# Sentry is the fake at FAKES too, whatever your .env holds: no test sends an error to Sentry, and
# the error reports' case reads there what the backend sent (ADR 0150). Production refuses it.
SENTRY_DSN="$(printf '%s' "$FAKES" | sed 's|//|//public@|')/sentry/1"
export SENTRY_DSN
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5434/artisankatha_e2e
# Redis's database 1, so the sessions of the tests and of your own backend never meet.
export REDIS_URL=redis://127.0.0.1:6381/1
docker compose exec -T postgres psql -U postgres -q \
  -c "DROP DATABASE IF EXISTS artisankatha_e2e WITH (FORCE)" -c "CREATE DATABASE artisankatha_e2e"
# Register's limit on tries counts in Redis (ADR 0091), so database 1 starts empty at each run too.
docker compose exec -T redis redis-cli -n 1 FLUSHDB > /dev/null
# --no-install: run the lockfile's Medusa, and stop if it is missing rather than fetch one.
npx --no-install medusa db:migrate
# The store, the old store's 73 pieces as drafts in their arrival batches, and the preview that
# publishes them, as a developer runs them.
npx --no-install medusa exec ./src/scripts/setup-store.ts
npx --no-install medusa exec ./src/scripts/seed.ts
npx --no-install medusa exec ./src/scripts/seed-preview.ts
# The storefront's publishable key, which setup-store made. It is public: every page sends it.
mkdir -p "$(dirname "$KEY_FILE")"
docker compose exec -T postgres psql -U postgres -d artisankatha_e2e -At \
  -c "select token from api_key where type = 'publishable' and revoked_at is null order by created_at limit 1" \
  > "$KEY_FILE"
# The operator that the revalidate journey signs in as: Playwright passes the address and the
# password (admin-api.ts). The speed budget's stack passes none, and needs no operator.
if [ -n "${OPERATOR_EMAIL:-}" ]; then
  npx --no-install medusa user --email "$OPERATOR_EMAIL" --password "$OPERATOR_PASSWORD"
fi
stack="$(cd ../../tests/e2e/stack && pwd)"
export NODE_OPTIONS="${NODE_OPTIONS:-} --import \"$stack/google.mjs\""
exec npx --no-install medusa start --host 127.0.0.1
