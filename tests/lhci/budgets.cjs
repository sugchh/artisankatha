// The speed budget's rows, from the old repo's tests/lhci/budgets.cjs, and the phone they mean.
// lighthouserc.cjs loads each page and asserts what Lighthouse CI can read, own-script.mjs weighs
// the store's own JavaScript from the reports, and calibrate.mjs asks for the CPU factor.
const STOREFRONT_URL = "http://localhost:3000"
const KB = 1024

// The phone, from the old repo's tests/lhci/calibrate.mjs (its ADR-128). The rows' 4x was set on
// a laptop that scores about 3,000 on Lighthouse's benchmark as calibrate.mjs runs it, so the
// phone scores about 750.
const LAPTOP_BENCHMARK = 3000
const LAPTOP_SLOWDOWN = 4
const PHONE_BENCHMARK = LAPTOP_BENCHMARK / LAPTOP_SLOWDOWN

/**
 * The CPU slowdown that makes a host with this benchmark the phone, to a tenth: less than 4x on a
 * slower host, and never under 1x. A faster host gets the laptop's 4x and no more (ADR 0045):
 * GitHub's fastest runners scored 4,239 and 4,437, and at 5.7x and 5.9x their blocking time went
 * past 200 ms on pages that stayed under 100 ms on the laptop at the same factor.
 */
const slowdownFor = (benchmarkIndex) =>
  Math.min(LAPTOP_SLOWDOWN, Math.max(1, Math.round((benchmarkIndex / PHONE_BENCHMARK) * 10) / 10))

// One row for each kind of page: the store's own first-load JavaScript and the first view's
// transfer as served (gzip, headers included), in KB, and lab LCP and TBT in ms where a row
// departs from the 2.0 s and 200 ms most rows share. The piece is a demo piece of the browser
// tests' seed (apps/backend/src/scripts/seed.ts). A row loads as a visitor who isn't
// signed in, a row with `session` as the shopper that session.cjs registers, and a row with
// `state` with the cookie its page reads: a registration waiting for its code, or a password link.
//
// A row with `photo` is a page whose largest paint is a photograph. Lighthouse's estimate counts
// every script that ran before the photograph painted in its fast load, so such a page loads a
// second time with Chrome itself slowed, at its address with `#slowed`, and its LCP comes from
// that load (ADR 0044). A row with `streams` is a page whose largest paint streams in behind the
// loader (ADR 0159). React shows what streams in no sooner than 300 ms after the page's first
// paint, so in the fast load the scripts have run first, and the estimate counts them too: its LCP
// comes from the slowed load as well (ADR 0101).
//
// A row with `slice` waits for that slice: its page doesn't exist yet, or it doesn't yet do what
// the old page did when the row was set (ADR 0026). The other rows load on every run.
const ORDER_PAGES = { script: 180, transfer: 500, beacon: false }

const ROWS = [
  { path: "/", script: 155, transfer: 900, photo: true },
  { path: "/shop", script: 155, transfer: 800, photo: true },
  // Its largest paint on a phone is its words: the pieces stand under its story.
  { path: "/crafts/kantha", script: 155, transfer: 800, streams: true },
  { path: "/products/sky-blue-floral-diary", script: 160, transfer: 800, photo: true },
  { path: "/search?q=kantha", script: 155, transfer: 800, photo: true },
  // The empty bag's largest paint is the first of the newest pieces' photographs (ADR 0084).
  { path: "/bag", script: 170, transfer: 500, photo: true },
  // The old checkout drew a signed-in shopper's empty bag. Ours sends that shopper to /bag.
  {
    path: "/checkout",
    script: 220,
    transfer: 1200,
    lcp: 2200,
    tbt: 350,
    beacon: false,
    session: true,
    slice: 57,
  },
  // The old page told a visitor without its cookie how to find the order. Ours sends a visitor
  // to Sign in, and tells a signed-in shopper whose account has no such order (ADR 0101).
  { path: "/order/confirmed/1", ...ORDER_PAGES, session: true, streams: true },
  // The order link's page loads cold: a visitor without its cookie, whom it points to the newest
  // email (ADR 0145).
  { path: "/order/view", ...ORDER_PAGES, streams: true },
  { path: "/login", ...ORDER_PAGES, streams: true },
  { path: "/register", ...ORDER_PAGES, streams: true },
  { path: "/register/confirm", ...ORDER_PAGES, state: "register", streams: true },
  { path: "/forgot-password", ...ORDER_PAGES, streams: true },
  { path: "/reset-password", ...ORDER_PAGES, state: "reset", streams: true },
  { path: "/account", ...ORDER_PAGES, session: true, streams: true },
  { path: "/account/addresses", ...ORDER_PAGES, session: true, streams: true },
  { path: "/account/addresses/new", ...ORDER_PAGES, session: true, streams: true },
  { path: "/account/details", ...ORDER_PAGES, session: true, streams: true },
  // About with six photographs, which session.cjs saves before its first load (ADR 0175).
  { path: "/about", script: 155, transfer: 500, photo: true },
  {
    path: "/policies/delivery-and-returns",
    script: 155,
    transfer: 400,
    lcp: 1800,
    tbt: 150,
    streams: true,
  },
  { path: "/blog", script: 155, transfer: 900, tbt: 150, slice: 70 },
  { path: "/blog/how-a-dokra-figure-is-cast", script: 155, transfer: 900, tbt: 150, slice: 70 },
  { path: "/products/sky-blue-floral-diary/reviews", script: 155, transfer: 800, slice: 75 },
]

/** The rows whose pages load on every run. */
const PAGES = ROWS.filter((row) => row.slice === undefined)

// What a page may ask of another site. A page that counts its visitors asks Cloudflare for the
// visitor count's script, once, after its load (ADR 0151). The run's browser finds no address for
// Cloudflare, so the request fails and weighs nothing: the row holds the store to that one request,
// and deploy/live.mjs weighs Cloudflare's script on the live store. A page with `beacon: false`
// asks nothing of anyone.
const BEACON_REQUESTS = 1

/** How many requests to another site a row's page may make. */
const thirdPartyRequests = (page) => (page.beacon === false ? 0 : BEACON_REQUESTS)

const urlOf = (page) => `${STOREFRONT_URL}${page.path}`

/**
 * Whether a row's LCP comes from its load with Chrome slowed: a photograph's page, or a page that
 * streams.
 */
const lcpFromSlowedLoad = (page) => Boolean(page.photo || page.streams)

/** The address of a page for its load with Chrome slowed. */
const slowedUrlOf = (page) => `${urlOf(page)}#slowed`

// What a row's loads take on GitHub's runner, from pull request 300's check: its three loads on
// the estimate about 30 s, and its three with Chrome slowed about 70 s more.
const SECONDS = { estimate: 30, slowed: 70 }

/** The seconds a row's loads take on GitHub. */
const secondsOf = (page) => SECONDS.estimate + (lcpFromSlowedLoad(page) ? SECONDS.slowed : 0)

/**
 * The rows one job loads. GitHub runs the speed budget in parts, each a job with a runner and a
 * stack of its own, and LHCI_PART names one as "2/4" (ADR 0142). The rows go to the parts one at a
 * time, the slowest first, each to the part with the fewest seconds so far, so the parts end at
 * about the same time and a row always lands in the same part. A part keeps the budget's order.
 * With no part named, every row loads, as on your Mac.
 */
function pagesOfPart(pages, named) {
  if (!named) return pages
  const [, part, parts] = (/^(\d+)\/(\d+)$/.exec(named) ?? []).map(Number)
  if (!(part >= 1 && part <= parts)) {
    throw new Error(`LHCI_PART is ${named}: name one part, such as 2/4, or leave it unset`)
  }
  const seconds = Array(parts).fill(0)
  const partOf = new Map()
  for (const page of [...pages].sort((a, b) => secondsOf(b) - secondsOf(a))) {
    const least = seconds.indexOf(Math.min(...seconds))
    seconds[least] += secondsOf(page)
    partOf.set(page, least + 1)
  }
  return pages.filter((page) => partOf.get(page) === part)
}

module.exports = {
  STOREFRONT_URL,
  KB,
  PHONE_BENCHMARK,
  ROWS,
  PAGES,
  slowdownFor,
  thirdPartyRequests,
  urlOf,
  lcpFromSlowedLoad,
  slowedUrlOf,
  secondsOf,
  pagesOfPart,
}
