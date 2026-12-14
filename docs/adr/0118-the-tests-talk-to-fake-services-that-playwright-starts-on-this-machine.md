---
status: accepted
---

# The tests talk to fake services that Playwright starts on this machine

Slice 39 in round 3. From this round on, the store that the owner runs on the Mac talks to real outside services from development accounts: Razorpay in Test Mode, then Shiprocket, Google's sign-in and Cloudflare's Turnstile. A test must reach none of them. GitHub's check has no keys, a real service answers slowly and changes its data, and a test that pays must not depend on someone else's server. Until now the browser tests' backend took Razorpay's test keys from the owner's `.env`: on the Mac a checkout showed Pay online and called Razorpay's real API, while GitHub had cash only. The old store answered this with one small HTTP server of fakes (its ADR 37: boundary fakes, no demo modes). This store brings it, shaped by the owner's answers of 14 December 2026.

## The fakes

- `tests/fakes/` holds the old store's four fakes, copied whole: Razorpay (orders, payments, captures, refunds, and control paths under `/_fake` where a test pays as the shopper would), Shiprocket (scenarios chosen by the delivery PIN), Google's token exchange and keys, and Cloudflare's Turnstile check. The old store's own check of the Cloudflare fake comes with them and runs in `npm test`.
- Razorpay's fake grows one call: `GET /orders/:id`. This store reads Razorpay's order before it takes a payment, to check the order is the session's, and the old store never did. Its own test, `tests/fakes/razorpay/index.test.mjs`, sits beside the fake, as the Cloudflare fake's does.
- `tests/fakes/server.mjs` is the one server. It answers `/health` and sends a request to the fake its first path segment names: `/razorpay`, `/shiprocket`, `/google` or `/cloudflare`. It listens on 127.0.0.1 only, on the port `PORT` names. A fake that throws fails its one request with a 500 and a line in the log, and the server stays up for the other tests. Its own test starts it on a free port and asks each fake once.
- The old server also answered HTTPS for Google's and Cloudflare's own host names, with a test certificate and its key in git, because the old CI stack's backend ran in Docker and reached those hosts by name. Here the backend runs on the runner, and the repo's commit hook stops a key. That listener waits for the lesson of Google sign-in, which first needs it.
- The Shiprocket, Google and Cloudflare fakes have no caller yet. Lessons 111 and 118 and the Turnstile lesson point their service at them.

## Who starts them

- Playwright starts the fakes with the backend and the storefront, and stops all three after the tests (`tests/e2e/playwright.config.ts`). The backend asks Razorpay nothing as it starts, so it doesn't matter which answers first. No Docker image, and `compose.yaml` keeps Postgres and Redis alone, so the owner's `npm run dev` runs no fake.
- The fakes' address is written once, as `FAKES` in `tests/e2e/stack/addresses.ts`, and the config passes it to `tests/e2e/stack/backend.sh`. The backend there always sends Razorpay's calls to the fake, with keys of its own, whatever the owner's `.env` holds: a value the script exports wins over `.env`, which Medusa's `loadEnv` never overrides. On the Mac and on GitHub alike a checkout offers Pay online.
- The store's own case `checkout/pay-online.spec.ts` pays through the fake: the backend makes the order at the fake, Playwright serves the fake Checkout in place of Razorpay's script, the test pays at the fake, and the backend checks the signature and reads the payment there before it places the order. Any other case that presses Pay with Pay online chosen gets the fake Checkout script too, so the browser never fetches Razorpay's own.
- The speed budget's stack runs the same `backend.sh` with the same address, and starts no fake. None of its pages asks Razorpay anything, and a call that did would find nothing on port 4010 and fail: it never reaches Razorpay.
- The backend's own tests on Postgres keep their Razorpay stand-in in process (`integration-tests/helpers/razorpay.ts`), which replaces `fetch` for the test and fails any other address.

## The setting

- `RAZORPAY_API_BASE_URL` sends the backend's Razorpay calls to another address. Unset, the store asks Razorpay itself. `.env.example` leaves it empty, so the owner's own backend talks to Razorpay's Test Mode with the owner's keys.
- Production refuses it, whatever its value, and so does any process in production mode, whatever `APP_ENV` says: the fake must never decide that an order is paid. The refusal reads one list of such settings, `FAKE_ADDRESSES` in `env.ts`, so Shiprocket's and Google's join it in their lessons. The fake's keys carry `not-for-production`, which production refuses too.

## Tests

- Brought whole: the old `tests/fakes/cloudflare/index.test.mjs`.
- The store's own: `tests/fakes/server.test.mjs` (the health check, 127.0.0.1 only, each fake under its path, and a path no fake answers), `tests/fakes/razorpay/index.test.mjs` (an order read back before and after it is paid, and one the fake never made), the backend's setting in `env.unit.spec.ts` (the fake taken outside production, refused in production), and `checkout/pay-online.spec.ts`.
- The old `env.unit.spec.ts` case "rejects the fake-service URLs and the email mock" still waits for slice 50: it names the email mock, which this store doesn't have.

## Consequences

- A browser test no longer behaves differently on the Mac and on GitHub because of the owner's keys.
- Port 4010 must be free when the browser tests start, as 3000 and 9000 must. The old store's development stack uses the same port on this Mac.
- The fakes answer as the real services answered when the old store recorded them, on 1 November 2026. When a service changes its answers, the fake is updated by hand, in the lesson that notices.
- Left for an Issue, from the reviews: one helper that fills a new address for the checkout's cases, which lesson 111's PINs will need; each fake's path name written in one place (today the server's map and the fake's own prefix both hold it); and the setting held to an address on this machine, which round 4's stack in Docker decides.
