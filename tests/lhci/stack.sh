#!/bin/sh
# Starts the browser tests' stack for Lighthouse CI, which runs this and stops it after the runs
# (lighthouserc.cjs). The backend's log goes to a file, so only the storefront prints "Ready in".
set -eu
cd "$(dirname "$0")/../e2e"
for port in 3000 9000 4010; do
  if curl -s --max-time 2 -o /dev/null "http://localhost:$port"; then
    echo "stack.sh: something answers on port $port already: stop npm run dev first" >&2
    exit 1
  fi
done
export KEY_FILE="$PWD/test-results/publishable-key"
# The fakes, as the browser tests have them (ADR 0118): the speed run's shopper confirms its
# emailed code from the fake SES (session.cjs, ADR 0130). None of its pages asks Razorpay or
# Shiprocket.
export FAKES=http://127.0.0.1:4010
mkdir -p test-results
rm -f "$KEY_FILE"
PORT=4010 node ../fakes/server.mjs > test-results/lhci-fakes.log 2>&1 &
PORT=9000 sh stack/backend.sh > test-results/lhci-backend.log 2>&1 &
# Lighthouse CI stops the stack only once it has started. If the storefront doesn't start, this
# stops the backend and the fakes: ports 9000 and 4010 were free above, so whatever listens there
# now is this run's.
if ! PORT=3000 MEDUSA_BACKEND_URL=http://localhost:9000 sh stack/storefront.sh; then
  for pid in $(lsof -tiTCP:9000 -sTCP:LISTEN) $(lsof -tiTCP:4010 -sTCP:LISTEN); do kill "$pid"; done
  exit 1
fi
