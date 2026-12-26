import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

import { adminApi, stockOf } from "../admin-api"
import { expectAccessible, expectNoOverflow, expectPageHeading } from "../browse/checks"
import { newestText } from "../inbox"
import { BACKEND, EDGE_IP_HEADER, freshAddress } from "../stack/addresses"
import { fakeOrder, installCheckoutFakes, payHeldCheckout } from "./fakes"
import { openedOrders, payButton } from "./journey"
import { shopperOf } from "./shopper"

// A shopper with the checkout open in more than one tab (ADR 0203), the store's own cases. A page of the
// checkout knows the bag that it was drawn from, and the browser's cookie names the bag of now: none once
// another tab has opened the bag's order, or a newer one. The cases buy a piece that no other case reads,
// and give it stock enough through Admin.

const PIECE = "colourful-fish-motif-tray"

/** A new shopper of this file's, whose bags hold its piece. */
const newShopper = (request: APIRequestContext) => shopperOf(request, PIECE)

// An address of this file's own: without one, every case's presses of Pay count as one shopper's.
test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: BACKEND })
  await (await stockOf(await adminApi(request), PIECE)).set(30)
  await request.dispose()
})

/** Another tab of the page's browser, on the checkout. */
async function checkoutTab(page: Page): Promise<Page> {
  const tab = await page.context().newPage()
  await openCheckout(tab)
  return tab
}

async function openCheckout(page: Page) {
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(payButton(page)).toBeEnabled()
}

/** The bag that the browser's cookie names. */
const bagNamed = async (page: Page) =>
  (await page.context().cookies()).find(({ name }) => name === "ak_cart")?.value

/** The number of the order whose page is open, "AK-1042". */
async function orderShown(page: Page): Promise<string> {
  await expectPageHeading(page, /^Order AK-\d+$/)
  return (await page.getByRole("heading", { level: 1 }).textContent())!.replace("Order ", "")
}

/** Every page that a tab opens from here on. */
function pagesOf(page: Page): string[] {
  const opened: string[] = []
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) opened.push(new URL(frame.url()).pathname)
  })
  return opened
}

const bagInHeader = (page: Page) => page.getByRole("banner").getByRole("link", { name: /^Bag/ })

test("Pay in any other tab opens the order that the first one paid for, whether Pay was pressed there before or the tab was only open", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "success")
  const shopper = await newShopper(page.request)
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)
  const pressed = await checkoutTab(page)
  const onlyOpen = await checkoutTab(page)

  // The payment window of the second tab opened, and was closed.
  await pressed.evaluate(() => Object.assign(window, { __razorpayScenario: "dismiss" }))
  await payButton(pressed).click()
  const closed = pressed.getByRole("main").getByRole("status").filter({ hasText: "You closed" })
  await expect(closed).toBeVisible()

  await payButton(page).click()
  const number = await orderShown(page)
  const [orderId = ""] = await openedOrders(page)
  expect(await openedOrders(pressed)).toEqual([orderId])
  expect(await bagNamed(page)).toBeUndefined()

  for (const tab of [pressed, onlyOpen]) {
    const pages = pagesOf(tab)
    await payButton(tab).click()
    expect(await orderShown(tab)).toBe(number)
    expect(pages.filter((path) => !path.startsWith("/order/confirmed/"))).toEqual([])
    // The tab's header knows by now that the bag is an order.
    await expect(bagInHeader(tab)).toHaveAccessibleName("Bag")
  }
  const { payments, refunds } = await fakeOrder(orderId)
  expect(payments).toHaveLength(1)
  expect(refunds).toEqual([])
})

// ADR 0205.
test("a payment made in the first tab once another tab ordered the bag in cash goes back, and the payment-confirming page and the email say that the shopper chose cash", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  const shopper = await newShopper(page.request)
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)
  const inCash = await checkoutTab(page)
  await payButton(page).click()
  await expect.poll(async () => (await openedOrders(page)).length).toBe(1)
  const [orderId = ""] = await openedOrders(page)

  const checkout = inCash.getByRole("main")
  await checkout.getByRole("radio", { name: /^Cash on delivery/ }).check()
  await checkout.getByRole("button", { name: "Place order" }).click()
  const number = await orderShown(inCash)

  await payHeldCheckout(page)
  await expect(page).toHaveURL(/\/order\/confirmed\/pending\?attempt=pa_/)
  await expectPageHeading(page, "We're refunding this payment")
  const main = page.getByRole("main")
  const { order, payments, refunds } = await fakeOrder(orderId)
  const chose = `You chose cash on delivery after paying online, so we're refunding your ₹${(order.amount / 100).toLocaleString("en-IN")} online payment.`
  await expect(
    main.getByText(
      `${chose} It goes back to the account you paid from. You'll have it within 5 to 7 working days. We'll email you the details.`,
      { exact: true }
    )
  ).toBeVisible()
  await expect(main.getByText(/bag changed/i)).toHaveCount(0)
  await expectAccessible(page)
  await page.setViewportSize({ width: 360, height: 740 })
  await expectNoOverflow(page)
  expect(payments).toHaveLength(1)
  expect(refunds).toHaveLength(1)

  const email = await newestText(shopper.credentials.email, "We're refunding your online payment")
  expect(email).toContain(chose)
  expect(email).not.toMatch(/bag changed/i)
  // The cash order stands.
  await inCash.reload()
  expect(await orderShown(inCash)).toBe(number)
})

test("a bag filled since stays in the header, and stays a bag, when a tab of the older one opens its order", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "success")
  const shopper = await newShopper(page.request)
  const { id: older } = await shopper.bag(1)
  await shopper.open(page, older)
  await openCheckout(page)
  const second = await checkoutTab(page)
  await payButton(page).click()
  const number = await orderShown(page)

  // The first tab goes on to fill a new bag.
  await page.goto(`/products/${PIECE}`)
  const main = page.getByRole("main")
  for (const count of ["1 piece", "2 pieces"]) {
    await main.getByRole("button", { name: "Add to bag", exact: true }).click()
    const added = page.getByRole("dialog", { name: "Added to your bag" })
    await expect(added).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(added).toBeHidden()
    await expect(bagInHeader(page)).toHaveAccessibleName(`Bag, ${count}`)
  }
  const newer = await bagNamed(page)
  expect(newer).toMatch(/^cart_/)
  expect(newer).not.toBe(older)

  await payButton(second).click()
  expect(await orderShown(second)).toBe(number)
  expect(await openedOrders(second)).toEqual([])
  expect(await bagNamed(second)).toBe(newer)
  await expect(bagInHeader(second)).toHaveAccessibleName("Bag, 2 pieces")
  await second.goto("/checkout")
  await expectPageHeading(second, "Check out")
  await expect(second.getByRole("main").getByText("2 pieces")).toBeVisible()
})

test("a page of an older bag that made no order says that the bag has changed, and pays for neither; one with another shopper's bag in it reads as one whose bag doesn't exist", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "success")
  const shopper = await newShopper(page.request)
  const theirs = await (await newShopper(page.request)).cashOrder()
  const { id: older } = await shopper.bag(1)
  const { id: newer, total } = await shopper.bag(2)
  await shopper.open(page, older)
  await openCheckout(page)
  await shopper.open(page, newer)

  const main = page.getByRole("main")
  const changed = main.getByText("Your bag has changed. Go back to your bag and check it.", {
    exact: true,
  })
  const pages = pagesOf(page)
  await payButton(page).click()
  await expect(changed).toBeVisible()
  // The page is the newer bag's from here on, and says what that one comes to.
  const pay = main.getByRole("button", { name: `Pay ₹${total.toLocaleString("en-IN")}` })
  await expect(pay).toBeEnabled()
  await expectAccessible(page)

  const drawnFrom = main.locator('input[name="bag"]')
  for (const id of [theirs, "cart_01KD000000000000000000000Z", "../orders"]) {
    await expect(drawnFrom).toHaveValue(newer)
    await drawnFrom.evaluate((field, value) => ((field as HTMLInputElement).value = value), id)
    const answered = page.waitForResponse((response) => response.request().method() === "POST")
    await pay.click()
    await (await answered).finished()
    await expect(changed).toBeVisible()
    await expect(pay).toBeEnabled()
  }
  // Each press drew the checkout again, and opened no other page and no payment window.
  expect(new Set(pages)).toEqual(new Set(["/checkout"]))
  expect(await openedOrders(page)).toEqual([])
  expect(await bagNamed(page)).toBe(newer)

  // Its own page pays for it.
  await pay.click()
  await orderShown(page)
  await expect(main.getByText("2 pieces").first()).toBeVisible()
})
