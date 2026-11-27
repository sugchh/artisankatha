#!/bin/sh
# Starts the backend for the browser tests. Playwright runs this, waits until /health answers,
# and stops it after the tests (playwright.config.ts). Your own database stays as it is: the
# tests get artisankatha_e2e on compose.yaml's Postgres, made empty at each run. Every value
# this script doesn't set comes from your .env, Razorpay's test keys too.
set -eu
cd "$(dirname "$0")/../../../apps/backend"
export APP_ENV=development NODE_ENV=development
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5434/artisankatha_e2e
# Redis's database 1, so the sessions of the tests and of your own backend never meet.
export REDIS_URL=redis://127.0.0.1:6381/1
docker compose exec -T postgres psql -U postgres -q \
  -c "DROP DATABASE IF EXISTS artisankatha_e2e WITH (FORCE)" -c "CREATE DATABASE artisankatha_e2e"
# --no-install: run the lockfile's Medusa, and stop if it is missing rather than fetch one.
npx --no-install medusa db:migrate
mkdir -p "$(dirname "$KEY_FILE")"
npx --no-install medusa exec ./src/scripts/seed-demo.ts "$KEY_FILE"
exec npx --no-install medusa start --host 127.0.0.1
