#!/bin/sh
# The pre-commit hook's check (.githooks/pre-commit, ADR 0012): refuses a
# commit that stages an environment file other than an `.env.example`, or
# that adds a line holding a key-shaped secret: a private key block, an AWS
# access key id, a Razorpay key id, or a GitHub or Sentry token. Test files
# (`__tests__/`, `*.test.*`, `*.spec.*`), the integration tests and
# `tests/fakes/` carry stand-ins shaped like keys and are exempt. A secret's
# value goes into `apps/backend/.env` or `apps/storefront/.env.local`, which
# git ignores.
set -eu

status=0

envs="$(git diff --cached --name-only --diff-filter=ACMR |
  grep -E '(^|/)\.env(\.[^/]*)?$' | grep -Ev '(^|/)\.env\.example$' || true)"
if [ -n "$envs" ]; then
  echo "pre-commit: an environment file is staged; its values stay in files that git ignores (ADR 0012):" >&2
  printf '%s\n' "$envs" | sed 's/^/  /' >&2
  status=1
fi

# Each added line as "<file><tab><line>", so a match names its file. A
# file's `+++` header comes between its `diff --git` line and its first
# `@@`, so an added line that starts with `++` is never read as one.
secret='-----BEGIN [A-Z ]*PRIVATE KEY-----|A[KS]IA[0-9A-Z]{16}|rzp_(live|test)_[A-Za-z0-9]{6,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{20,}|sntrys_[A-Za-z0-9+/=_]{20,}'
tab="$(printf '\t')"
files="$(git diff --cached -U0 --no-color --diff-filter=ACMR --src-prefix=a/ --dst-prefix=b/ |
  awk '/^diff --git / { header = 1; next }
    header && /^\+\+\+ / { file = substr($0, 7); next }
    /^@@/ { header = 0; next }
    !header && /^\+/ { print file "\t" substr($0, 2) }' |
  grep -E "^[^$tab]*$tab.*($secret)" | cut -f1 |
  grep -Ev '(^|/)(__tests__|integration-tests)/|\.(test|spec)\.[^/]*$|^tests/fakes/' | sort -u || true)"
if [ -n "$files" ]; then
  echo "pre-commit: a line this commit adds holds what looks like a secret; move its value into a file that git ignores (ADR 0012):" >&2
  printf '%s\n' "$files" | sed 's/^/  /' >&2
  status=1
fi

# The skill's own check, `git diff --staged | grep -i
# "password\|secret\|api_key\|token"`, shown for a look rather than refused:
# the store's code handles passwords and tokens by name on most commits.
words="$(git diff --cached -U0 --no-color --diff-filter=ACMR |
  grep '^+' | grep -v '^+++ ' | grep -i 'password\|secret\|api_key\|token' || true)"
if [ -n "$words" ]; then
  echo "pre-commit: $(printf '%s\n' "$words" | wc -l | tr -d ' ') added line(s) name a password, secret, api_key or token; check that none holds a value:" >&2
  printf '%s\n' "$words" | head -n 10 | cut -c1-160 | sed 's/^/  /' >&2
fi

exit "$status"
