---
status: accepted
---

# The speed budget runs in the check, on Lighthouse's simulated phone

The old repo held every page to a row of `tests/lhci/budgets.cjs`: its own JavaScript, its transfer, its fonts, its requests to other sites, its images, its layout shift, and its lab LCP and TBT on a slow phone. Lighthouse CI ran those rows on the operator's Mac before each release, not on pull requests (the old ADR-316). From lesson 32 the new repo runs them in the one check on every pull request: `npm run test:lhci`, after the browser tests and with their scripts for the stack.

The owner chose on 27 November 2026 how Lighthouse slows the page: simulated, in the check.

## Considered options

Measured on 27 November 2026 on the owner's Mac, 7 pages with 3 runs each:

- Simulated, chosen. Lighthouse loads each page at full speed and works out what the phone would paint. The 21 runs took about 3.5 minutes.
- Applied, as the old repo did (its ADR-112). Chrome itself is slowed while the page loads, and Lighthouse waits at least 5.25 seconds after the load before it stops. The 21 runs took about 9.5 minutes, which would take the check past its 10-minute limit.
- Applied, with one run a page. About as fast as simulated, but with no median: the shop's first run read 2.05 s and the next two 1.47 s.

## What changed from the old files

1. The rows load `http://localhost:3000`, the storefront that `stack.sh` starts with the browser tests' two scripts, in place of the old CI stack behind Caddy. The piece is the demo diary.
2. A row whose page doesn't exist yet, or whose old page did something else, carries `slice` and waits for it, as a skipped test does (ADR 0011): 15 rows. Two of those pages exist. The checkout sends a signed-in shopper with an empty bag to `/bag`, where the old one drew the empty bag (slice 57). The confirmation page sends a visitor to Sign in, where the old one told them how to find the order (slice 61). Until slice 79 brings the analytics beacon, no page may load anything from another site.
3. `session.cjs` registers its own shopper through the backend's API, as the storefront's Register does, since the stack has no CI customer. The workspace names `puppeteer-core`, which Lighthouse CI's docs ask for when a `puppeteerScript` is set; the old repo used the copy that Lighthouse brings.
4. Lighthouse 13 no longer names the LCP image's request, so `lcp-image.mjs` holds every image a page loads to 120 KB. That is stricter: an image that isn't the largest paint counts too.
5. Lighthouse CI 0.16 names its reports `lhr-<time>-<number>.json`, so both scripts read that name. `chromeFlags` is gone: with a `puppeteerScript`, Lighthouse CI ignores it and prints a warning, and Puppeteer gets the sandbox flag already.

## Consequences

- Simulated numbers aren't applied ones. On 27 November the shop and the piece read 2.36 to 2.43 s simulated and 1.49 and 1.76 s applied: past their 2.0 s warning line, under the 2.5 s line that fails the check. The text pages read 0.76 s simulated and 1.4 to 1.8 s applied. Bytes, JavaScript, fonts, images and layout shift read the same either way. `LHCI_THROTTLING=devtools npm run test:lhci` gives the applied numbers on the Mac.
- The check grows by about 4 minutes: Chromium's download of about 190 MB, the stack's start, the calibration and the 21 runs. The first run on GitHub gives the real number.
- The reports stay in `tests/lhci/.lighthouseci`, which git ignores. The config names no `upload`, so Lighthouse CI sends them nowhere. Its temporary public storage would put each page's report on a public address.
- `npm run test:lhci` and `npm run test:e2e` share the database `artisankatha_e2e` and the ports 3000 and 9000, so they run one at a time, with `npm run dev` stopped.
