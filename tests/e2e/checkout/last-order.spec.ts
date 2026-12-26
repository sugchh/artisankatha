import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

import { adminApi, stockOf } from "../admin-api"
import {
  expectAccessible,
  expectNoOverflow,
  expectPageHeading,
  waitForStillPage,
} from "../browse/checks"
import { BACKEND, EDGE_IP_HEADER, freshAddress } from "../stack/addresses"
import { installCheckoutFakes, payAtFake } from "./fakes"
import { openedOrders, payButton } from "./journey"
import { moveOrderBack, shopperOf } from "./shopper"

// A shopper who comes back to the bag or the checkout once their bag is an order (ADR 0203), the store's
// own cases. The browser that paid was closed, or never showed the order, so its cookie still names that
// bag. The cases buy a piece that no other case reads, and give it stock enough through Admin.

const PIECE = "painted-man-face-wall-art"

/** A new shopper of this file's, whose bags hold its piece. */
const newShopper = (request: APIRequestContext) => shopperOf(request, PIECE)

// An address of this file's own: without one, every case's presses of Pay count as one shopper's.
test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: BACKEND })
  await (await stockOf(await adminApi(request), PIECE)).set(30)
  await request.dispose()
})

const cookieOf = async (page: Page, name: string) =>
  (await page.context().cookies()).find((cookie) => cookie.name === name)?.value

/** What the empty bag says of the last order, and its link to it. */
const lastOrder = (page: Page) => {
  const said = page.getByRole("main").getByRole("status").filter({ hasText: "Your last order" })
  return { said, link: said.getByRole("link", { name: "See your order" }) }
}

/** The empty bag as it opened, with nothing of an order. Next.js keeps earlier pages in it, hidden. */
async function expectNoOrder(page: Page) {
  await expect(page).toHaveURL(/\/bag$/)
  await expectPageHeading(page, "Your bag is empty")
  await waitForStillPage(page)
  const orders = page.getByRole("main").getByText(/AK-\d+/)
  await expect(orders.filter({ visible: true })).toHaveCount(0)
}

/**
 * Opens the bag or the checkout, which lands on the empty bag, with the last order's words over it. A
 * store that takes longer than the page may wait leaves them out, so a slow machine opens it again.
 */
async function expectLastOrderAt(page: Page, path: "/bag" | "/checkout") {
  await expect(async () => {
    await page.goto(path)
    await expect(lastOrder(page).link).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await expect(page).toHaveURL(/\/bag$/)
  await expectPageHeading(page, "Your bag is empty")
}

test("a browser that was closed on a paid bag names the order when it comes back to the bag or the checkout, with a link that opens it, for a day after it was placed", async ({
  page,
}) => {
  const context = page.context()
  await installCheckoutFakes(context, "hold")
  const shopper = await newShopper(page.request)
  const { id: bag } = await shopper.bag(1)
  await shopper.open(page, bag)
  await page.goto("/checkout")
  await payButton(page).click()
  await expect.poll(async () => (await openedOrders(page)).length).toBe(1)
  const [orderId = ""] = await openedOrders(page)
  const attempt = (await cookieOf(page, "ak_paying"))!

  // The shopper pays, the browser is closed at the bank, and the store makes the order by itself.
  await payAtFake(orderId)
  await page.close()
  await shopper.settle(attempt)

  const back = await context.newPage()
  expect(await cookieOf(back, "ak_cart")).toBe(bag)
  await expectLastOrderAt(back, "/bag")
  await expectLastOrderAt(back, "/checkout")
  for (const size of [
    { width: 360, height: 740 },
    { width: 1280, height: 800 },
  ]) {
    await back.setViewportSize(size)
    await expect(lastOrder(back).said).toBeInViewport({ ratio: 1 })
    await expectAccessible(back)
    await expectNoOverflow(back)
  }
  const words = (await lastOrder(back).said.innerText()).replace(/\s+/g, " ").trim()
  expect(words).toMatch(/^Your last order, AK-\d+, is placed\. See your order$/)
  await lastOrder(back).link.click()
  await expectPageHeading(back, `Order ${/AK-\d+/.exec(words)![0]}`)

  await moveOrderBack(bag, 48)
  for (const path of ["/bag", "/checkout"]) {
    await back.goto(path)
    await expectNoOrder(back)
  }
})

test("a shopper who fills a new bag after the order sees that bag, and nothing of the last order", async ({
  page,
}) => {
  const shopper = await newShopper(page.request)
  const ordered = await shopper.cashOrder()
  await shopper.open(page, ordered)
  await expectLastOrderAt(page, "/bag")

  const main = page.getByRole("main")
  await page.goto(`/products/${PIECE}`)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
  expect(await cookieOf(page, "ak_cart")).not.toBe(ordered)

  await page.goto("/bag")
  await expectPageHeading(page, "Your bag")
  await expect(main.getByRole("button", { name: /^Remove / })).toHaveCount(1)
  await expect(lastOrder(page).said).toHaveCount(0)
})

test("a shopper whose session has ended reads of the order once they have signed in again", async ({
  page,
}) => {
  const shopper = await newShopper(page.request)
  const ordered = await shopper.cashOrder()
  await shopper.open(page, ordered)
  await page.context().clearCookies({ name: "ak_jwt" })
  await page.goto("/checkout")
  await expectPageHeading(page, "Sign in to check out")
  const main = page.getByRole("main")
  await main.getByLabel("Email").fill(shopper.credentials.email)
  await main.getByLabel("Password", { exact: true }).fill(shopper.credentials.password)
  await main.getByRole("button", { name: "Sign in" }).click()
  await expect(page).toHaveURL(/\/bag$/)
  expect(await cookieOf(page, "ak_cart")).toBe(ordered)
  await expectLastOrderAt(page, "/bag")
})

test("nobody but the shopper whose order it is reads of it in the same browser: not once they have signed out, also at Back, nor without a session, nor another shopper", async ({
  page,
}) => {
  const shopper = await newShopper(page.request)
  const ordered = await shopper.cashOrder()
  await shopper.open(page, ordered)
  await expectLastOrderAt(page, "/bag")

  // The session ended, and the cookie still names the bag.
  await page.context().clearCookies({ name: "ak_jwt" })
  expect(await cookieOf(page, "ak_cart")).toBe(ordered)
  await page.goto("/bag")
  await expectNoOrder(page)
  await page.goto("/checkout")
  await expectPageHeading(page, "Sign in to check out")
  await expect(page.getByRole("main").getByText(/AK-\d+/)).toHaveCount(0)

  // Another shopper, on the browser that still holds this one's bag.
  const other = await newShopper(page.request)
  await other.open(page, ordered)
  for (const path of ["/bag", "/checkout"]) {
    await page.goto(path)
    await expectNoOrder(page)
  }

  // The shopper signs out in the page, and whoever has the browser next goes back to the bag.
  await shopper.open(page, ordered)
  await expectLastOrderAt(page, "/bag")
  await page.getByRole("banner").getByRole("link", { name: "Account", exact: true }).click()
  await expectPageHeading(page, "Your orders")
  await page
    .getByRole("navigation", { name: "Your account" })
    .getByRole("link", { name: "Your details" })
    .click()
  await expectPageHeading(page, "Your details")
  await page
    .getByRole("main")
    .getByRole("region", { name: "Sign out" })
    .getByRole("button", { name: "Sign out" })
    .click()
  await expect(page).toHaveURL("/")
  await page.evaluate(() => history.go(-3))
  await expectNoOrder(page)
})
