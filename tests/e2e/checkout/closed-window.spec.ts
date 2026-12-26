import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type Request,
  type Route,
} from "@playwright/test"

import { adminApi, stockOf } from "../admin-api"
import { expectAccessible, expectPageHeading } from "../browse/checks"
import { BACKEND, EDGE_IP_HEADER, freshAddress } from "../stack/addresses"
import {
  CHECKOUT_SCRIPT,
  closeHeldCheckout,
  fakeOrder,
  installCheckoutFakes,
  payAtFake,
  razorpayReads,
} from "./fakes"
import { holdBar, openedOrders, payButton } from "./journey"
import { shopperOf } from "./shopper"

// What the checkout says once its payment window is gone (ADR 0203), the store's own cases. The shopper may
// have paid all the same, in another tab or at the bank, so the page asks the store before it says a word.
// Each case closes a window that stood open, or one that never opened. They buy a piece that no other case
// reads, and give it stock enough through Admin.

const PIECE = "painted-woman-face-wall-art"

/** What the page says once nobody has paid, and while nobody can say. */
const CLOSED =
  "You closed the payment window. If you haven't paid in another tab, press Pay to open it again."

test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: BACKEND })
  await (await stockOf(await adminApi(request), PIECE)).set(40)
  await request.dispose()
})

/** What a press came to, under Pay: the one region with these words. */
const said = (page: Page, words: string | RegExp) =>
  page.getByRole("main").getByRole("status").filter({ hasText: words })

async function openCheckout(page: Page) {
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(payButton(page)).toBeEnabled()
}

/** A new shopper's checkout, for a bag of one piece. */
async function shopperAt(page: Page, request: APIRequestContext) {
  const shopper = await shopperOf(request, PIECE)
  const { id } = await shopper.bag(1)
  await shopper.open(page, id)
  await openCheckout(page)
  return { shopper, bag: id }
}

/** Pay pressed, and Razorpay's window open over the page. Answers its Razorpay order. */
async function openWindow(page: Page): Promise<string> {
  await payButton(page).click()
  await expect(said(page, "Pay in the window over this page.")).toBeVisible()
  return (await openedOrders(page)).at(-1)!
}

/** The page's ask about its attempt: the server function with the attempt's id alone. */
const isAsk = (request: Request) =>
  request.method() === "POST" &&
  Boolean(request.headers()["next-action"]) &&
  /^\["pa_\w+"\]$/.test(request.postData() ?? "")

/** Has the page's next ask wait here. `arrived` answers it once the page has sent it. */
async function holdAsk(page: Page) {
  let reached: (route: Route) => void = () => {}
  const arrived = new Promise<Route>((resolve) => (reached = resolve))
  let held = false
  await page.route("**/checkout", async (route) => {
    if (held || !isAsk(route.request())) return route.fallback()
    held = true
    reached(route)
  })
  return { arrived }
}

const checking = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: "Checking payment" })

/** The number of the order whose page is open, "AK-1042". */
async function orderShown(page: Page): Promise<string> {
  await expectPageHeading(page, /^Order AK-\d+$/)
  return (await page.getByRole("heading", { level: 1 }).textContent())!.replace("Order ", "")
}

/** Razorpay has the one payment of the order, and nobody gave it back. */
async function expectPaidOnce(orderId: string) {
  const { payments, refunds } = await fakeOrder(orderId)
  expect(payments).toHaveLength(1)
  expect(refunds).toEqual([])
}

test("closing the window opens the order that another tab paid for, or placed in cash, meanwhile", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  for (const way of ["Pay", "Place order"] as const) {
    await shopperAt(page, page.request)
    const orderId = await openWindow(page)
    const other = await page.context().newPage()
    await openCheckout(other)
    if (way === "Pay") {
      await other.evaluate(() => Object.assign(window, { __razorpayScenario: "success" }))
      await payButton(other).click()
    } else {
      const main = other.getByRole("main")
      await main.getByRole("radio", { name: /^Cash on delivery/ }).check()
      await main.getByRole("button", { name: "Place order" }).click()
    }
    const number = await orderShown(other)
    await other.close()

    await closeHeldCheckout(page)
    expect(await orderShown(page)).toBe(number)
    expect(await openedOrders(page)).toEqual([orderId])
    if (way === "Pay") await expectPaidOnce(orderId)
  }
})

test("closing it once the payment is there, though no order is made of it yet, goes to the payment-confirming page, and Back never shows Pay again", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  await shopperAt(page, page.request)
  const orderId = await openWindow(page)
  await payAtFake(orderId)
  // Razorpay says that the payment is there, and is gone again before the order is made.
  await razorpayReads(orderId, "down", 1)

  await closeHeldCheckout(page)
  await expect(page).toHaveURL(/\/order\/confirmed\/pending\?attempt=pa_/)
  await expectPageHeading(page, "We're confirming your payment")

  await page.goBack()
  await expect(page).toHaveURL(/\/order\/confirmed\/pending\?attempt=pa_/)
  await expectPageHeading(page, "We're confirming your payment")
  await expect(payButton(page)).toHaveCount(0)
  await expectPaidOnce(orderId)
})

test("closing it unpaid says so only once the store has answered: Pay reads Checking payment until then, and opens the same payment again", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  await shopperAt(page, page.request)
  const orderId = await openWindow(page)
  const { arrived } = await holdAsk(page)

  await closeHeldCheckout(page)
  const asked = await arrived
  await expect(checking(page)).toHaveAttribute("aria-busy", "true")
  await expect(checking(page)).toBeFocused()
  await expect(payButton(page)).toHaveCount(0)
  await expect(holdBar(page)).toBeVisible()
  await expect(said(page, /payment window|nothing is ordered/)).toHaveCount(0)
  await expectAccessible(page)
  // The shopper goes on in the form, and the answer leaves the focus there.
  const phone = page.getByRole("main").getByLabel("Mobile number")
  await phone.focus()

  await asked.continue()
  await expect(said(page, CLOSED)).toHaveText(CLOSED)
  await expect(phone).toBeFocused()
  await expect(payButton(page)).toBeEnabled()
  await expect(holdBar(page)).toBeVisible()
  await expectAccessible(page)

  expect(await openWindow(page)).toBe(orderId)
  await closeHeldCheckout(page)
  await expect(said(page, CLOSED)).toBeVisible()
  await expect(payButton(page)).toBeFocused()
  expect((await fakeOrder(orderId)).payments).toEqual([])
})

test("closing it while nobody can say whether it was paid reads the same: Razorpay away, no connection, the shop itself away, and a shopper who signed out", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  await shopperAt(page, page.request)
  const orderId = await openWindow(page)
  await razorpayReads(orderId, "down")
  await closeHeldCheckout(page)
  await expect(said(page, CLOSED)).toBeVisible()
  await razorpayReads(orderId, "up")

  await openWindow(page)
  const { arrived } = await holdAsk(page)
  await closeHeldCheckout(page)
  await (await arrived).abort("internetdisconnected")
  await expect(said(page, CLOSED)).toBeVisible()
  await expect(payButton(page)).toBeEnabled()

  // The edge answers for a storefront that is starting again.
  await openWindow(page)
  const { arrived: again } = await holdAsk(page)
  await closeHeldCheckout(page)
  await (await again).fulfill({ status: 502, body: "" })
  await expect(said(page, CLOSED)).toBeVisible()
  await expect(payButton(page)).toBeEnabled()

  await openWindow(page)
  await page.context().clearCookies({ name: "ak_jwt" })
  await closeHeldCheckout(page)
  await expect(said(page, CLOSED)).toBeVisible()
  await expect(page).toHaveURL(/\/checkout$/)
})

test("a store that takes over ten seconds gives Pay back with the same words, and its answer still opens the order", async ({
  page,
}) => {
  await page.clock.install()
  await installCheckoutFakes(page.context(), "hold")
  await shopperAt(page, page.request)
  const orderId = await openWindow(page)
  const { arrived } = await holdAsk(page)
  await closeHeldCheckout(page)
  const asked = await arrived

  await page.clock.fastForward(9_000)
  await expect(checking(page)).toBeVisible()
  await page.clock.fastForward(1_500)
  await expect(said(page, CLOSED)).toBeVisible()
  await expect(payButton(page)).toBeEnabled()

  await payAtFake(orderId)
  await asked.continue()
  await orderShown(page)
  await expectPaidOnce(orderId)
})

test("a hold that runs out while the store is asked says so in its dialog, whose Try paying again goes through", async ({
  page,
}) => {
  await page.clock.install()
  await installCheckoutFakes(page.context(), "hold")
  await shopperAt(page, page.request)
  await openWindow(page)
  const { arrived } = await holdAsk(page)
  // Razorpay closes its window a moment before the hold is over.
  await page.clock.fastForward(596_000)
  await closeHeldCheckout(page)
  const asked = await arrived
  await page.clock.fastForward(5_000)
  const dialog = page.getByRole("alertdialog", { name: "Your 10 minutes are up" })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Try paying again" }).click()
  await expect(dialog).toBeHidden()

  await asked.continue()
  await expect.poll(async () => (await openedOrders(page)).length).toBe(2)
  await expect(said(page, "Pay in the window over this page.")).toBeVisible()
})

test("closing it once the payment goes back, since the bag changed in another tab, says so", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  const { shopper, bag } = await shopperAt(page, page.request)
  const orderId = await openWindow(page)
  await shopper.addTo(bag)
  await payAtFake(orderId)

  const { arrived } = await holdAsk(page)
  await closeHeldCheckout(page)
  const asked = await arrived
  await expect(checking(page)).toBeFocused()
  // The shopper goes on in the form, and the answer leaves the focus there.
  const phone = page.getByRole("main").getByLabel("Mobile number")
  await phone.focus()
  await asked.continue()
  await expect(
    said(page, /^Your bag changed while you paid, so we're refunding that payment\./)
  ).toBeVisible()
  await expect(phone).toBeFocused()
  await expect(holdBar(page)).toHaveCount(0)
  expect((await fakeOrder(orderId)).refunds).toHaveLength(1)
})

test("a window that didn't open says that nothing is ordered only where the store has checked it, and a payment that is there opens its order", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  let isBlocked = false
  await page
    .context()
    .route(CHECKOUT_SCRIPT, (route) => (isBlocked ? route.abort() : route.fallback()))
  await shopperAt(page, page.request)
  const orderId = await openWindow(page)
  isBlocked = true
  await openCheckout(page)

  const main = page.getByRole("main")
  const checked =
    "The payment window didn't open, so nothing is ordered. Try again, or choose cash on delivery."
  const unchecked = "The payment window didn't open. Try again, or choose cash on delivery."
  await payButton(page).click()
  await expect(main.getByText(checked, { exact: true })).toBeVisible()
  await expect(payButton(page)).toBeFocused()

  await razorpayReads(orderId, "down")
  await payButton(page).click()
  await expect(main.getByText(unchecked, { exact: true })).toBeVisible()
  await expect(main.getByText(checked, { exact: true })).toHaveCount(0)
  await razorpayReads(orderId, "up")

  // Another tab's payment comes while this one's window doesn't open.
  const { arrived } = await holdAsk(page)
  await payButton(page).click()
  const asked = await arrived
  await payAtFake(orderId)
  await asked.continue()
  await orderShown(page)
  await expectPaidOnce(orderId)
})
