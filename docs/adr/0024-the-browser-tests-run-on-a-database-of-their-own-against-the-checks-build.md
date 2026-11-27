---
status: accepted
---

# The browser tests run on a database of their own, against the check's build

From lesson 31 Playwright opens every page a shopper meets in round 1 at a phone's 360 px and a laptop's 1,280 px, the old store's two widths. On each page it checks the one heading, that nothing is wider than the screen, and that axe finds no violation of the WCAG 2.2 AA rules. It also opens Admin's sign-in page at 390 px and checks that the form draws: no test did when pull request 79 broke that page (ADR 0017). The tests live in their own workspace, `tests/e2e`, at the old repo's path.

The tests register a shopper and place a cash order on every run, so they need a store whose data they may change. The owner chose a database of the tests' own on 27 November 2026. Playwright starts the store and stops it after the tests (`webServer` in `playwright.config.ts`):

1. `stack/backend.sh` empties the database `artisankatha_e2e` on the Postgres of `compose.yaml`, runs Medusa's migrations, and runs `seed-demo.ts`: the store set up as `setup-store.ts` does it, and two pieces of the old catalogue with the owner's photographs. The seed writes the publishable key into a file. Then Medusa starts on port 9000 in development mode, where Vite serves Admin's page.
2. `stack/storefront.sh` waits until the backend takes the key from that file, then starts the build that `npm run check` made: `next start` on port 3000, with `APP_ENV=development`.

Playwright 1.65.1's runner starts the two in that order, each once the one before answers, and only then runs a global setup. Its docs say an array of servers may start at once, so `storefront.sh` waits for the key in any case. Both servers say `reuseExistingServer: false`, which the docs give no default for: an address that answers already stops the run.

## Considered options

- The owner's own servers, as they run. Nothing to stop first, but each run would add a customer and an order to the owner's data, and a test would depend on what the owner changed by hand.
- A second compose project. It would bring its own Postgres and Redis, with ports of their own, and a second pair of containers to start and stop.
- Other ports, so that `npm run dev` could keep running. The photographs stop that: Medusa writes `http://localhost:9000/static/…` into a photograph's address whatever its port, and `next start` reads the photographs' address again from `.env.example`, which says port 9000.

## Consequences

- `npm run dev` stops before `npm run test:e2e`. A port that is taken already stops Playwright with "is already used".
- `npm run test:e2e` builds the storefront through Turborepo first, from its cache when nothing changed, so the tests never read an old build.
- The database is empty at the start of each run, so a test may register shoppers and place orders.
- The demo pieces keep no stock count (`manage_inventory: false`), so the orders of many runs never sell them out.
- The tests' backend reads the owner's `.env` for each value the script doesn't set. On the Mac that brings Razorpay's test keys, and the checkout offers both ways to pay; on GitHub it offers cash only. The test chooses cash in both places. A blank value can't switch Razorpay off, because Medusa's `loadEnv` fills a blank variable from `.env`. A browser test of Razorpay's window needs a stand-in for Razorpay, as the old repo's checkout journeys have (`tests/e2e/checkout/fakes.ts`).
- `storefront.sh` starts the storefront only once the backend takes the seed's key. A backend that took port 9000 in the meantime, such as `npm run dev`, stops the run before a test writes anything.
- The tests' sessions sit in Redis's database 1, apart from the owner's backend in database 0.
- The check installs Chromium's headless shell and its libraries on every run, without a cache, as Playwright's docs advise. Its limit is 10 minutes, the owner's choice on 27 November 2026.
- `scripts/check-skips.mjs` reads `tests/` too, so a skipped browser test must name its slice (ADR 0011).
- This stack runs in development mode. Round 4's journeys run against the production images.
