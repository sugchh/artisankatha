#!/bin/sh
# npm run test:scripts: proves the pre-commit hook's secrets check refuses a
# commit that stages an environment file or adds a line holding a key-shaped
# secret (ADR 0012), names the file, and lets through an `.env.example`, a test
# file's stand-in keys and an ordinary change. Each case stages files in a
# throwaway repository and runs the check there, as the hook would.
set -eu
# The fixture's own git commands must not follow an inherited GIT_DIR either:
# `git init` and `git commit` would write into that repository.
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars)
check="$(cd "$(dirname "$0")" && pwd)/check-staged-secrets.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# No global or system config of this machine (a signing key, a hooks path)
# reaches the fixture's commits.
GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL

status=0
fail() {
  echo "check-staged-secrets.test: $1" >&2
  status=1
}

# A fresh repository holding one committed file, so every case stages its own.
fresh() {
  rm -rf "$tmp/repo"
  git init -q "$tmp/repo"
  printf 'one\n' >"$tmp/repo/README.md"
  git -C "$tmp/repo" add README.md
  git -C "$tmp/repo" commit -q -m "chore: start"
}
# Writes $2 to the path $1 in the repository and stages it.
stage() {
  mkdir -p "$(dirname "$tmp/repo/$1")"
  printf '%s\n' "$2" >"$tmp/repo/$1"
  git -C "$tmp/repo" add "$1"
}
run_check() { (cd "$tmp/repo" && sh "$check" >"$tmp/out" 2>&1); }

# Fails unless the hook refuses what is staged and names the file.
refuses() {
  if run_check; then
    fail "the hook let through $1"
  elif ! grep -q "$1" "$tmp/out"; then
    fail "the hook refused without naming $1: $(cat "$tmp/out")"
  fi
}
takes() {
  run_check || fail "the hook refused $1: $(cat "$tmp/out")"
}

fresh
stage apps/backend/.env "DATABASE_URL=postgres://x"
refuses apps/backend/.env

fresh
stage .env.production "RAZORPAY_KEY_SECRET=x"
refuses .env.production

fresh
stage apps/backend/src/config/keys.ts 'export const id = "rzp_live_A1b2C3d4E5f6G7"'
refuses apps/backend/src/config/keys.ts

fresh
stage deploy/id_ed25519 "-----BEGIN OPENSSH PRIVATE KEY-----"
refuses deploy/id_ed25519

fresh
stage scripts/upload.mjs 'const key = "AKIAQWERTYUIOPASDFGHJ"'
refuses scripts/upload.mjs

fresh
stage notes.md "token ghp_abcdefghijklmnopqrstuvwxyz0123456789"
refuses notes.md

fresh
stage README.md "sntrys_eyJpYXQiOjE3MDAwMDAwMDAuMH0abcdef"
refuses README.md

# An added line that starts with "++" is content, not a file header: its
# secret is named under its own file, which no exemption covers.
fresh
stage notes.md "$(printf '++ b/tests/fakes/x\nrzp_live_A1b2C3d4E5f6G7')"
refuses notes.md

# A secret already committed is not this commit's: only added lines count.
fresh
stage legacy.ts 'const id = "rzp_live_A1b2C3d4E5f6G7"'
git -C "$tmp/repo" commit -q -m "chore: legacy"
stage legacy.ts "$(printf 'const id = "rzp_live_A1b2C3d4E5f6G7"\nconst other = 1')"
takes "an unchanged line in a file it edits"

fresh
stage apps/backend/.env.example "RAZORPAY_KEY_ID="
stage apps/backend/src/config/__tests__/env.unit.spec.ts 'const id = "rzp_live_A1b2C3d4E5f6G7"'
stage scripts/keys.test.mjs 'const key = "AKIAIOSFODNN7EXAMPLE"'
stage tests/fakes/tls/key.pem "-----BEGIN PRIVATE KEY-----"
takes "an .env.example, test files and a fake service's key"

fresh
stage apps/storefront/src/app/page.tsx "export default function Page() { return null }"
takes "an ordinary change"

fresh
stage apps/storefront/src/lib/pay.ts 'const keyId = "rzp_test_A1b2C3d4E5f6G7"'
refuses apps/storefront/src/lib/pay.ts

fresh
stage apps/backend/integration-tests/setup.js 'process.env.RAZORPAY_KEY_ID = "rzp_test_notARealKey"'
takes "a stand-in key in the setup of the integration tests"

# The skill's grep is shown, never refused: a line naming a token passes, and
# the hook lists it for a look.
fresh
stage apps/storefront/src/lib/reset.ts 'export const resetToken = readResetToken(url)'
takes "a line naming a token"
grep -q "resetToken" "$tmp/out" || fail "the hook did not show the line naming a token: $(cat "$tmp/out")"

[ "$status" -eq 0 ] && echo "check-staged-secrets.test: staged environment files and key-shaped secrets are refused; examples, tests and ordinary changes pass"
exit "$status"
