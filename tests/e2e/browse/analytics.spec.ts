import { expect, test, type BrowserContext, type Page } from "@playwright/test"

import { signInCiShopper } from "../ci-shopper"
import { expectPageHeading } from "./checks"

// Cloudflare Web Analytics (04 E.10, T9.3; ADR-40, ADR-179), at 1280 and
// 360 px: the beacon counts the page views of every page of the stall but
// the checkout's and an order's, whose paths carry a shopper's details or an
// order's capability. It loads once the page has loaded, with the build's
// token, and only in a page load that opened on a counted path: the beacon
// follows the soft navigations of the page it started in and reports the
// address it finds, so every Checkout is a page load of its own and the
// checkout opens without it. The CI image's token names no Web Analytics
// site, and each test here serves an inert stand-in for the beacon, so
// these journeys report nothing to Cloudflare. Checking out needs an account
// (TMA.8, ADR-226), so each journey is the CI test customer's, signed in.
//
// The old file, kept beside the browse journeys so it runs at both widths (ADR 0151). A build for
// the tests carries a token of zeros (npm run test:e2e). This store's checkout sends an empty bag to
// the bag's page, which counts, so the checkout is read through its two journeys alone. The account
// and sign-in pages join the pages that never count, as in the old account.spec.ts and
// register.spec.ts, and so does a page that moves to the account without a load.

const BEACON = "https://static.cloudflareinsights.com/beacon.min.js"
// The batch piece, three in stock, which adding to a bag holds back from nobody.
const PIECE = "/products/blue-accent-lidded-basket"

test.beforeEach(async ({ context }) => {
  await signInCiShopper(context)
})

/** Serves an inert beacon to every page of the context, and lists the path of each page load that asked for it. */
async function recordBeacon(context: BrowserContext): Promise<string[]> {
  const loads: string[] = []
  await context.route(BEACON, (route) => {
    loads.push(new URL(route.request().frame().url()).pathname)
    return route.fulfill({ contentType: "text/javascript", body: "" })
  })
  return loads
}

const beaconOf = (page: Page) => page.locator(`script[src="${BEACON}"]`)

/** The path the page's own load opened on, which a soft navigation leaves as it was. */
const loadedPath = (page: Page) =>
  page.evaluate(() => new URL(performance.getEntriesByType("navigation")[0]!.name).pathname)

/** The checkout, after a Checkout from the piece's page load: a page load of its own, without the beacon, which asked only on the piece's page. */
async function expectCheckoutWithoutBeacon(page: Page, loads: string[]) {
  await expectPageHeading(page, "Check out")
  await page.waitForLoadState("load")
  expect(await loadedPath(page)).toBe("/checkout")
  await expect(beaconOf(page)).toHaveCount(0)
  expect(loads).toEqual([PIECE])
}

test("the beacon counts a policy page once it has loaded, with the build's token", async ({
  page,
  context,
}) => {
  const loads = await recordBeacon(context)

  await page.goto("/policies/delivery-and-returns")

  await expect(beaconOf(page)).toHaveAttribute("data-cf-beacon", /^\{"token":"[0-9a-f]{32}"\}$/)
  expect(loads).toEqual(["/policies/delivery-and-returns"])
})

test("the beacon never loads on an order's pages, the account or sign-in", async ({
  page,
  context,
}) => {
  const loads = await recordBeacon(context)
  // The empty bag, a counted page, first: the stand-in answers here.
  await page.goto("/bag")
  await expect(beaconOf(page)).toBeAttached()

  // The order page, a confirmation, an order link the backend refuses, which answers with the
  // order page, then the account, and sign-in as someone signed out sees it.
  const open = ["/order/view", "/order/confirmed/1", "/order/forged.token", "/account"]
  for (const path of [...open, "/account/addresses", "/forgot-password"]) {
    await page.goto(path)
    await page.waitForLoadState("load")
    await expect(beaconOf(page)).toHaveCount(0)
  }
  await context.clearCookies()
  for (const path of ["/login", "/register"]) {
    await page.goto(path)
    await page.waitForLoadState("load")
    expect(await loadedPath(page)).toBe(path)
    await expect(beaconOf(page)).toHaveCount(0)
  }
  expect(loads).toEqual(["/bag"])
})

test("Checkout in the bag drawer opens the checkout as a page load of its own, without the beacon", async ({
  page,
  context,
}) => {
  const loads = await recordBeacon(context)
  await page.goto(PIECE)
  await expect(beaconOf(page)).toBeAttached()

  await page.getByRole("main").getByRole("button", { name: "Add to bag", exact: true }).click()
  await page
    .getByRole("dialog", { name: "Added to your bag" })
    .getByRole("link", { name: "Checkout" })
    .click()

  await expectCheckoutWithoutBeacon(page, loads)
})

test("Checkout on the bag page opens the checkout as a page load of its own, without the beacon", async ({
  page,
  context,
}) => {
  const loads = await recordBeacon(context)
  await page.goto(PIECE)
  await page.getByRole("main").getByRole("button", { name: "Add to bag", exact: true }).click()
  await page
    .getByRole("dialog", { name: "Added to your bag" })
    .getByRole("link", { name: "View bag" })
    .click()
  await expectPageHeading(page, "Your bag")

  // The bag's Checkout: in the summary from 768 px, in the buy bar below.
  await page.getByRole("link", { name: "Checkout" }).filter({ visible: true }).first().click()

  await expectCheckoutWithoutBeacon(page, loads)
})
