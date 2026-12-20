import { describe, expect, it } from "vitest"

import { beaconLoader } from "./analytics"

// The seam is the loader the root layout writes, run as a page load opened
// on a path runs it: once the page has loaded, it adds Cloudflare's beacon
// with the build's token, or nothing (04 E.10). It touches three browser
// globals, so each run hands it stand-ins for those three; the browser's own
// run is the content journey's (tests/e2e/browse/analytics.spec.ts).
//
// The old file, with each address written out, as this store has no table of routes (ADR 0151).

const TOKEN = "0123456789abcdef0123456789abcdef"
const BEACON = {
  src: "https://static.cloudflareinsights.com/beacon.min.js",
  dataset: { cfBeacon: `{"token":"${TOKEN}"}` },
}

type Added = { src: string; dataset: Record<string, string> }

/** The scripts the loader adds to a page load opened on the path: none before the load event, then what it adds on it. */
function scriptsAdded(path: string): Added[] {
  const added: Added[] = []
  const onLoad: (() => void)[] = []
  const document = {
    createElement: (): Added => ({ src: "", dataset: {} }),
    body: { append: (script: Added) => added.push(script) },
  }
  const addEventListener = (type: string, listener: () => void) => {
    if (type === "load") onLoad.push(listener)
  }
  const pathname = new URL(path, "https://artisankatha.com").pathname
  new Function("location", "document", "addEventListener", beaconLoader(TOKEN))(
    { pathname },
    document,
    addEventListener
  )
  expect(added).toEqual([])
  for (const listener of onLoad) listener()
  return added
}

describe("beaconLoader", () => {
  it("adds the beacon with the token once a page of the stall has loaded", () => {
    for (const path of [
      "/",
      "/products/blue-accent-lidded-basket",
      "/bag",
      "/policies/delivery-and-returns",
      "/search?q=kantha",
      // A path that only begins with the checkout's or the order pages' word.
      "/checkouts",
      "/orders",
    ]) {
      expect(scriptsAdded(path), path).toEqual([BEACON])
    }
  })

  it("adds nothing on the checkout or any order page", () => {
    for (const path of [
      "/checkout",
      "/checkout?payment=failed",
      "/order/confirmed/order_01",
      "/order/confirmed/pending?attempt=pa_01",
      "/order/eyJvIjoib3JkZXJfMDEifQ.q1w2-E3r4_T5y6",
      "/order/view",
      "/order/view/invoice",
      "/order",
    ]) {
      expect(scriptsAdded(path), path).toEqual([])
    }
  })

  it("adds nothing on the account and sign-in pages (ADR-226)", () => {
    for (const path of [
      "/account",
      "/account?page=2",
      "/account/orders/order_01",
      "/login",
      "/login?error=google",
      "/login/google/callback",
      "/register",
      "/register?error=account_exists",
      "/register/confirm",
      "/forgot-password",
      "/forgot-password?sent=1",
      "/reset-password/head.body.sig",
      "/reset-password",
    ]) {
      expect(scriptsAdded(path), path).toEqual([])
    }
    expect(scriptsAdded("/accounts"), "/accounts").toEqual([BEACON])
    expect(scriptsAdded("/registered"), "/registered").toEqual([BEACON])
    expect(scriptsAdded("/forgot-passwords"), "/forgot-passwords").toEqual([BEACON])
  })
})
