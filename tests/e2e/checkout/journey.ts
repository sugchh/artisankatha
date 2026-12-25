import { expect, type Page } from "@playwright/test"

import { expectPageHeading } from "../browse/checks"
import { freshMobile, signInCiShopper, type Credentials } from "../ci-shopper"
import { openedCheckouts } from "./fakes"

// The steps the checkout's journeys share (hold.spec.ts, confirming.spec.ts): a shopper of its
// own signed in with a piece in the bag, the address at a PIN code the fake Shiprocket serves, and
// the parts of the checkout they read.

/**
 * Signs a new shopper in, adds the piece to the bag and opens the checkout, waiting for its load
 * event: until its stylesheet holds, a breakpoint's twin in the header reads as visible. Answers
 * the shopper's email and password.
 */
export async function shopperAtCheckout(page: Page, piecePath: string): Promise<Credentials> {
  const credentials = await signInCiShopper(page.context())
  const main = page.getByRole("main")
  await page.goto(piecePath)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await page.waitForLoadState("load")
  return credentials
}

/** The same checkout, for a journey that signs in no second time. Answers the shopper's email. */
export async function checkoutFrom(page: Page, piecePath: string): Promise<string> {
  return (await shopperAtCheckout(page, piecePath)).email
}

/** Fills the mobile number and a new address at a PIN code the fake Shiprocket serves. */
export async function fillAddress(page: Page) {
  const main = page.getByRole("main")
  await main.getByLabel("Mobile number").fill(freshMobile())
  await main.getByLabel("PIN code").fill("700029")
  await expect(main.getByRole("status").filter({ hasText: "We deliver to 700029" })).toBeVisible()
  await main.getByLabel("City or district").fill("Kolkata")
  await main.getByLabel("State").selectOption("West Bengal")
  await main.getByLabel("House, flat or building").fill("12 Lake Road")
  await main.getByLabel("Street, area or locality").fill("Southern Avenue")
}

/** The one Pay button, named by the amount (ADR 0095). */
export const payButton = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: /^Pay ₹/ })

/** The hold bar at the top of the checkout (DESIGN.md, Hold bar). */
export const holdBar = (page: Page) => page.locator("[data-hold-bar]")

/** The Razorpay order of each window the page opened, in order. */
export const openedOrders = async (page: Page) =>
  (await openedCheckouts(page)).map((opened) => opened.order_id)
