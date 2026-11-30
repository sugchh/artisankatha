#!/bin/sh
# The speed budget, in two passes of Lighthouse CI into one folder of reports (ADR 0044): first
# every page on Lighthouse's simulated phone, then each page whose largest paint is a photograph
# again, with Chrome itself slowed. Each pass starts the browser tests' stack with stack.sh and
# stops it after its runs. One assertion then reads both passes, and the two scripts after it
# weigh the images and the store's own JavaScript.
set -eu
cd "$(dirname "$0")"
LHCI_CPU_SLOWDOWN=$(node calibrate.mjs)
export LHCI_CPU_SLOWDOWN
# --no-install: run the lockfile's Lighthouse CI, and stop if it is missing rather than fetch one.
LHCI_THROTTLING=simulate npx --no-install lhci collect --config lighthouserc.cjs
LHCI_THROTTLING=devtools npx --no-install lhci collect --config lighthouserc.cjs --additive
npx --no-install lhci assert --config lighthouserc.cjs
node lcp-image.mjs
node own-script.mjs
