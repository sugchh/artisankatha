import { readFileSync } from "node:fs"

import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type Request,
  type Route,
} from "@playwright/test"

import { expectAccessible, expectNoOverflow, expectPageHeading } from "../browse/checks"
import { newestText } from "../inbox"
import {
  BACKEND,
  CLIENT_IP_HEADER,
  EDGE_IP_HEADER,
  FAKES,
  KEY_FILE,
  freshAddress,
} from "../stack/addresses"
import {
  RAZORPAY_FAKE,
  fakeOrder,
  installCheckoutFakes,
  openedCheckouts,
  payAtFake,
  payHeldCheckout,
  signedFieldsOf,
} from "./fakes"
import {
  checkoutFrom,
  fillAddress,
  holdBar,
  openedOrders,
  payButton,
  shopperAtCheckout,
} from "./journey"

// What happens after the shopper pays (ADR 0138), from the old store's checkout.spec.ts: a payment
// for a bag that changed in another tab is refunded with the apology email and never becomes an
// order, so no confirmation goes; once the window hands back a payment and the confirm is slowed,
// Pay reads "Confirming payment", busy with its spinner, at 1,280 and 360 px; and a confirm past
// its wait, or one that gets no answer once the browser is online again, lands on the
// payment-confirming page, which says where the email goes and opens the order once the store
// settles it, and the order's one confirmation reaches the shopper's account email (ADR 0139).
// Axe at 1,280 and 360 px, nothing overflowing.
//
// The store's own changes to the old journeys: the checkout has no phone buy bar yet (slice 60), so
// Pay is read in the form; the hold bar stays while the store confirms (the design review's E3 and
// F3); the confirm is the store's own server function, and the backend confirms only for the
// attempt's own shopper (ADR 0098), so a journey settles the attempt with the shopper's session; an
// order's page is its account's, so the move to it drops the cart cookie and no order cookie is
// set; the emails are read at the fake SES, where each journey's address also holds its sign-up
// code, so a journey counts the confirmations alone; the order page's note says the confirmation
// email carries the order's link (ADR 0145); and each journey signs a shopper of its own in, and
// orders a diary that no other case reads. The old journey through Razorpay's redirect return
// waits for slice 60. A confirm the backend can't settle yet is the store's own journey: the same
// page, reached from the window, with Razorpay's reads down.

const PIECE = "/products/forest-green-floral-diary"
const PHONE_PIECE = "/products/mustard-blue-motif-diary"
const UNHEARD_PIECE = "/products/black-cream-woven-tray"
const REOPENED_PIECE = "/products/orange-sunburst-woven-tray"
const RETURNED_PIECE = "/products/blue-accent-oval-woven-tray"
const SLOW_PIECE = "/products/openwork-woven-hat"
const SIGNED_OUT_PIECE = "/products/painted-fish-conch-utensil-pair"
// The connection notice's title.
const UNANSWERED = "We didn't hear back from the stall"

// An address of this file's own: without one, every case's presses of Pay count as one shopper's.
test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

/** An amount in paise as the store writes it: "₹849". */
const rupees = (amount: number) => `₹${(amount / 100).toLocaleString("en-IN")}`

/** The confirm the page posts once the window hands back the payment: the server function with the signed fields. */
const isConfirm = (request: Request) =>
  request.method() === "POST" &&
  Boolean(request.headers()["next-action"]) &&
  (request.postData() ?? "").includes("razorpay_signature")

/**
 * Holds the page's confirm in the browser, unanswered, until the journey ends it with the held
 * route; every other request goes on. `arrived` resolves once the page has posted it.
 */
async function holdConfirm(page: Page) {
  let held: Route | undefined
  let reached = () => {}
  const arrived = new Promise<void>((resolve) => (reached = resolve))
  await page.route("**/checkout", async (route) => {
    if (!isConfirm(route.request())) return route.fallback()
    held = route
    reached()
  })
  return {
    arrived,
    route: () => {
      if (!held) throw new Error("the page has not posted its confirm")
      return held
    },
  }
}

/** The shopper's session token, which the storefront keeps in its cookie. */
async function sessionToken(context: BrowserContext): Promise<string> {
  const token = (await context.cookies()).find((cookie) => cookie.name === "ak_jwt")?.value
  expect(token).toBeTruthy()
  return token!
}

/** The headers a journey's own call to the store's API carries for the signed-in shopper. */
async function shopperHeaders(context: BrowserContext) {
  return {
    authorization: `Bearer ${await sessionToken(context)}`,
    "x-publishable-api-key": readFileSync(KEY_FILE, "utf8").trim(),
    [CLIENT_IP_HEADER]: freshAddress(),
  }
}

/**
 * Settles the attempt on the backend with its payment's signed fields, as a late handler or the
 * job that finishes late payments would, for a confirm that never reached the store. The backend
 * confirms an attempt for its own shopper alone (ADR 0098), so the call carries their session.
 */
async function confirmOnBackend(
  context: BrowserContext,
  attemptId: string,
  fields: Readonly<Record<string, string>>
) {
  const confirmed = await context.request.post(
    `${BACKEND}/store/payment-attempts/${attemptId}/confirm`,
    { headers: await shopperHeaders(context), data: fields }
  )
  expect(confirmed.ok(), await confirmed.text()).toBe(true)
}

/**
 * Razorpay down for the order's payments once `after` more reads of them were answered, slower than the
 * checkout may wait, or back up (the fake's outage control).
 */
async function razorpayReads(orderId: string, reads: "down" | "slow" | "up", after = 0) {
  const response = await fetch(`${RAZORPAY_FAKE}/_fake/orders/${orderId}/outage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reads, after }),
  })
  expect(response.ok).toBe(true)
}

/** The payment-confirming state the page went to for the attempt, never an error; answers the attempt's id. */
async function expectConfirmingState(page: Page) {
  await expect(page).toHaveURL(/\/order\/confirmed\/pending\?attempt=pa_/)
  const main = page.getByRole("main")
  await expectPageHeading(page, "We're confirming your payment")
  await expect(main.getByText("Confirming now", { exact: true })).toBeVisible()
  await expect(main.getByText(/fail/i)).toHaveCount(0)
  await expect(page.getByText("Something went wrong")).toHaveCount(0)
  return new URL(page.url()).searchParams.get("attempt") ?? ""
}

/** Pay's in-progress form once the window hands back a payment, with the hold bar kept. */
async function expectConfirmingPayment(page: Page) {
  const pay = page.getByRole("main").getByRole("button", { name: "Confirming payment" })
  await expect(pay).toHaveAttribute("aria-busy", "true")
  await expect(pay.locator('[data-slot="spinner"]')).toBeVisible()
  await expect(payButton(page)).toHaveCount(0)
  await expect(holdBar(page)).toBeVisible()
}

/**
 * The order's page, which the payment-confirming page opened, naming the account's email, with the
 * cart cookie gone; answers the order's number as it reads there, "AK-1042".
 */
async function expectConfirmation(page: Page, email: string): Promise<string> {
  await expectPageHeading(page, /^Order AK-\d+$/)
  const main = page.getByRole("main")
  await expect(main.getByText(`We've emailed the details to ${email}.`)).toBeVisible()
  await expect(main.getByText("Online payment.").filter({ visible: true })).toBeVisible()
  await expect(main.getByText("The confirmation email carries a link to this order.")).toBeVisible()
  const cookies = await page.context().cookies()
  expect(cookies.find((cookie) => cookie.name === "ak_cart")).toBeUndefined()
  const heading = await page.getByRole("heading", { level: 1 }).textContent()
  return heading!.replace("Order ", "")
}

/** The subject every order confirmation carries, before its order's number. */
const CONFIRMED = "We've got your order"

/** The subjects of the order confirmations the fake SES has sent to an address. */
async function confirmationsTo(address: string): Promise<string[]> {
  const answer = await fetch(`${FAKES}/ses/sent?to=${encodeURIComponent(address)}`)
  const { messages } = (await answer.json()) as { messages: { subject: string }[] }
  return messages.map(({ subject }) => subject).filter((subject) => subject.startsWith(CONFIRMED))
}

/** The order's one confirmation, at the shopper's address. */
async function expectOneEmail(email: string, number: string) {
  await expect
    .poll(() => confirmationsTo(email), { timeout: 30_000 })
    .toEqual([`${CONFIRMED} ${number}`])
}

test("a payment for a bag that changed in another tab is refunded with an apology, and never becomes an order", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL })
  await installCheckoutFakes(context, "hold")
  const page = await context.newPage()
  try {
    const email = await checkoutFrom(page, PIECE)
    await fillAddress(page)
    const main = page.getByRole("main")
    await payButton(page).click()
    let orderId = ""
    let amount = 0
    await expect(async () => {
      const opened = await openedCheckouts(page)
      expect(opened).toHaveLength(1)
      orderId = opened[0]!.order_id
      amount = opened[0]!.amount
    }).toPass()

    // While Razorpay is open, the shopper adds a piece in another tab.
    const other = await context.newPage()
    await other.goto(PHONE_PIECE)
    await other.getByRole("main").getByRole("button", { name: "Add to bag", exact: true }).click()
    await expect(other.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
    await other.close()

    // The payment for the bag as it was arrives: refunded, never an order.
    await payHeldCheckout(page)
    await expect(
      main.getByText(
        `Your bag changed while you paid, so we're refunding that payment. It reaches your account within 5 to 7 working days. Check your bag, then pay again.`
      )
    ).toBeVisible()
    await expect(page).toHaveURL(/\/checkout$/)
    const { payments, refunds } = await fakeOrder(orderId)
    expect(payments).toHaveLength(1)
    expect(refunds).toEqual([expect.objectContaining({ amount, speed_requested: "optimum" })])
    expect((refunds[0] as { receipt: string | null }).receipt).toMatch(/^late_pa_/)

    // The apology for the earlier bag, and no order confirmation.
    const apology = await newestText(email, `We've started your ${rupees(amount)} refund`)
    expect(apology).toContain("Your bag changed while you paid")
    expect(await confirmationsTo(email)).toEqual([])
    // The bag never became an order.
    const cartId = (await context.cookies()).find((cookie) => cookie.name === "ak_cart")?.value
    const read = await context.request.get(`${BACKEND}/store/carts/${cartId}?fields=completed_at`, {
      headers: await shopperHeaders(context),
    })
    expect(read.ok(), await read.text()).toBe(true)
    const { cart } = (await read.json()) as { cart: { completed_at: string | null } }
    expect(cart.completed_at).toBeNull()
  } finally {
    await context.close()
  }
})

// The store's own (ADR 0200).
test("a refund that Razorpay refuses reads on the payment-confirming page as taking longer, with an email to come when it goes", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL })
  await installCheckoutFakes(context, "hold")
  const page = await context.newPage()
  try {
    await checkoutFrom(page, PIECE)
    await fillAddress(page)
    await payButton(page).click()
    await expect(async () => expect(await openedCheckouts(page)).toHaveLength(1)).toPass()
    const { order_id, amount } = (await openedCheckouts(page))[0]!
    const refused = await fetch(`${RAZORPAY_FAKE}/_fake/orders/${order_id}/refunds`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "refused" }),
    })
    expect(refused.ok).toBe(true)

    const other = await context.newPage()
    await other.goto(PHONE_PIECE)
    await other.getByRole("main").getByRole("button", { name: "Add to bag", exact: true }).click()
    await expect(other.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
    await other.close()
    await payHeldCheckout(page)
    await expect(page.getByRole("main").getByText(/^Your bag changed while you paid/)).toBeVisible()
    expect((await fakeOrder(order_id)).refunds).toEqual([])

    const attempt = (await context.cookies()).find(({ name }) => name === "ak_paying")?.value
    await page.goto(`/order/confirmed/pending?attempt=${attempt}`)
    await expectPageHeading(page, "We're refunding this payment")
    const words = `Your refund of ${rupees(amount)} is taking longer than usual. We're on it, and we'll email you when it goes.`
    await expect(page.getByRole("main").getByText(words)).toBeVisible()
    await expectAccessible(page)
    await page.setViewportSize({ width: 360, height: 800 })
    await expectNoOverflow(page)
  } finally {
    await context.close()
  }
})

test.skip("slice 60: a return the backend cannot settle yet lands on the confirming state, which moves to the order once it converts", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36 Instagram 330.0.0.40.92",
  })
  await installCheckoutFakes(context, "redirect")
  // Razorpay cannot be read when the return handler confirms the payment.
  let orderId = ""
  await context.route(`${RAZORPAY_FAKE}/_fake/checkout/redirect*`, async (route) => {
    orderId = new URL(route.request().url()).searchParams.get("order_id") ?? ""
    await razorpayReads(orderId, "down")
    await route.continue()
  })
  const page = await context.newPage()
  try {
    const email = await checkoutFrom(page, PIECE)
    await fillAddress(page)
    const returned = page.waitForRequest(
      (request) =>
        request.url().includes("/checkout/razorpay/return?attempt=") && request.method() === "POST"
    )
    await payButton(page).click()
    const callback = await returned
    const attemptId = new URL(callback.url()).searchParams.get("attempt")
    const fields = Object.fromEntries(new URLSearchParams(callback.postData() ?? ""))

    await expect(page).toHaveURL(`/order/confirmed/pending?attempt=${attemptId}`)
    const main = page.getByRole("main")
    await expectPageHeading(page, "We're confirming your payment")
    await expect(main.getByText("Confirming now", { exact: true })).toBeVisible()
    await expect(
      main.getByText(
        /^Your payment of ₹[\d,]+ reached us\. We're making sure it's complete, and we'll email you either way\.$/
      )
    ).toBeVisible()
    await expect(main.getByText(`The email goes to ${email}`)).toBeVisible()
    await expect(main.getByRole("heading", { name: "Your bag" })).toBeVisible()
    await expect(main.getByText(/fail/i)).toHaveCount(0)
    await expectAccessible(page)
    await expectNoOverflow(page)

    await razorpayReads(orderId, "up")
    await confirmOnBackend(context, attemptId ?? "", fields)
    const number = await expectConfirmation(page, email)
    await expectOneEmail(email, number)
  } finally {
    await context.close()
  }
})

// The store's own: the old journey above reaches the page by Razorpay's redirect return. From the
// window, a confirm that finds Razorpay down leaves the attempt holding, so the page goes there at
// once.
test("a confirm the backend can't settle yet goes to the payment-confirming page, which says so beside the bag and opens the order once it converts", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL })
  await installCheckoutFakes(context, "hold")
  const page = await context.newPage()
  try {
    const email = await checkoutFrom(page, PIECE)
    await fillAddress(page)
    await payButton(page).click()
    await expect.poll(async () => (await openedOrders(page)).length).toBe(1)
    const [opened] = await openedCheckouts(page)
    const orderId = opened!.order_id
    // Razorpay can't be read when the store confirms the payment.
    await razorpayReads(orderId, "down")
    await payHeldCheckout(page)

    const attemptId = await expectConfirmingState(page)
    const main = page.getByRole("main")
    await expect(
      main.getByText(
        `Your payment of ${rupees(opened!.amount)} reached us. We're making sure it's complete, and we'll email you either way.`,
        { exact: true }
      )
    ).toBeVisible()
    await expect(main.getByRole("status")).toHaveText(
      "This page opens your order by itself as soon as we've confirmed it. If you close it, look in Your orders later."
    )
    await expect(
      main.getByRole("status").getByRole("link", { name: "Your orders" })
    ).toHaveAttribute("href", "/account")
    // Where the email goes, and the bag the payment was for beside the words; the tracker is a
    // phone's.
    await expect(main.getByText(`The email goes to ${email}`)).toBeVisible()
    await expect(main.getByRole("heading", { name: "Your bag" })).toBeVisible()
    await expect(main.getByRole("list", { name: "Your payment's progress" })).toBeHidden()
    await expect(page).toHaveTitle("Confirming your payment | ArtisanKatha")
    await expectAccessible(page)
    await expectNoOverflow(page)

    // Razorpay is back and the attempt settles: the page moves to the order by itself.
    await razorpayReads(orderId, "up")
    await confirmOnBackend(context, attemptId, signedFieldsOf(orderId))
    const number = await expectConfirmation(page, email)
    await expectOneEmail(email, number)
  } finally {
    await context.close()
  }
})

// The store's own (ADR 0196): the window closed at the bank, and Place order is pressed for the same bag.
test("cash is refused while the store can't check for a payment, and a payment it finds goes to the payment-confirming page, which opens its order", async ({
  page,
}) => {
  const context = page.context()
  await installCheckoutFakes(context, "dismiss")
  const email = await checkoutFrom(page, UNHEARD_PIECE)
  await fillAddress(page)
  const main = page.getByRole("main")
  await payButton(page).click()
  await expect.poll(async () => (await openedOrders(page)).length).toBe(1)
  const [orderId = ""] = await openedOrders(page)
  await payAtFake(orderId)

  await razorpayReads(orderId, "down")
  await main.getByRole("radio", { name: /^Cash on delivery/ }).check()
  const place = main.getByRole("button", { name: "Place order" })
  await place.click()
  const refused = main.getByText(
    "We can't check your last payment just now. Try again in a minute.",
    { exact: true }
  )
  await expect(refused).toBeVisible()
  await expect(page).toHaveURL(/\/checkout$/)
  await expectAccessible(page)

  // Razorpay says that the payment is there, and is gone again before the order is made.
  await razorpayReads(orderId, "down", 1)
  await place.click()
  const attemptId = await expectConfirmingState(page)
  await razorpayReads(orderId, "up")
  await confirmOnBackend(context, attemptId, signedFieldsOf(orderId))
  const number = await expectConfirmation(page, email)
  await expectOneEmail(email, number)
})

// The store's own (ADR 0196): the checkout asks whether its bag is paid for, as it opens.
test.describe("a checkout whose payment window closed at the bank", () => {
  /** Pay pressed on the piece, and its window closed. The account's email, and the Razorpay order. */
  async function closedAtTheBank(page: Page, piece: string) {
    await installCheckoutFakes(page.context(), "dismiss")
    const email = await checkoutFrom(page, piece)
    await fillAddress(page)
    await payButton(page).click()
    const closed = page.getByRole("main").getByRole("status").filter({ hasText: "You closed" })
    await expect(closed).toBeVisible()
    const [orderId = ""] = await openedOrders(page)
    return { email, orderId }
  }
  /** Razorpay has the one payment, and nobody gave it back. */
  async function expectPaidOnce(orderId: string) {
    const { payments, refunds } = await fakeOrder(orderId)
    expect(payments).toHaveLength(1)
    expect(refunds).toEqual([])
  }

  test("reads that the payment is being confirmed once it is reloaded, with no Pay, and opens the order by itself", async ({
    page,
  }) => {
    const { email, orderId } = await closedAtTheBank(page, REOPENED_PIECE)
    await payAtFake(orderId)

    // Razorpay says that the payment is there, and is gone again before the order is made.
    await razorpayReads(orderId, "down", 1)
    await page.reload()
    await expectConfirmingState(page)
    await expect(payButton(page)).toHaveCount(0)
    await expectAccessible(page)

    // Opened once more: nobody but the store itself makes the order.
    await razorpayReads(orderId, "up")
    await page.goto("/checkout")
    const number = await expectConfirmation(page, email)
    await expectOneEmail(email, number)
    await expectPaidOnce(orderId)
  })

  test("asks the store again at Back, with Pay turned off meanwhile: unpaid it is offered again, and paid the order opens", async ({
    page,
  }) => {
    const { email, orderId } = await closedAtTheBank(page, RETURNED_PIECE)
    const main = page.getByRole("main")
    /** Leaves for the bag and comes back. Answers the page's ask of the store, which waits here. */
    async function toBagAndBack(): Promise<Route> {
      await main.getByRole("link", { name: "Edit bag" }).click()
      await expectPageHeading(page, "Your bag")
      let asked: Route | undefined
      await page.route("**/checkout?_rsc=*", (route) => void (asked = route), { times: 1 })
      await page.goBack()
      const checking = main.getByRole("button", { name: "Checking payment" })
      await expect(checking).toHaveAttribute("aria-busy", "true")
      await expect(payButton(page)).toHaveCount(0)
      await expect.poll(() => asked !== undefined).toBe(true)
      return asked!
    }

    await (await toBagAndBack()).continue()
    await expect(payButton(page)).toBeEnabled()
    await expect(page).toHaveURL(/\/checkout$/)

    const asked = await toBagAndBack()
    await payAtFake(orderId)
    await asked.continue()
    await expectConfirmation(page, email)
    await expectPaidOnce(orderId)
  })

  test("shows Pay while Razorpay is slower than the page may wait, and the press opens the order", async ({
    page,
  }) => {
    const { email, orderId } = await closedAtTheBank(page, SLOW_PIECE)
    await payAtFake(orderId)
    await razorpayReads(orderId, "slow")
    await page.reload()
    await expect(payButton(page)).toBeEnabled()
    await razorpayReads(orderId, "up")
    await payButton(page).click()
    await expectConfirmation(page, email)
    expect(await openedOrders(page)).toEqual([])
    await expectPaidOnce(orderId)
  })
})

// The store's own (ADR 0204): the payment came, and the browser that made it has no session any more.
test("a shopper who signed out in another tab while paying reads at Sign in that the payment is being checked, there alone, and signing in opens the order", async ({
  page,
  browser,
  baseURL,
}) => {
  const context = page.context()
  await installCheckoutFakes(context, "hold")
  const { email, password } = await shopperAtCheckout(page, SIGNED_OUT_PIECE)
  await fillAddress(page)
  await payButton(page).click()
  await expect.poll(async () => (await openedOrders(page)).length).toBe(1)
  const [orderId = ""] = await openedOrders(page)
  const accepted = Date.now()

  // While Razorpay is open, the shopper signs out in another tab.
  const other = await context.newPage()
  await other.goto("/account/details")
  await other
    .getByRole("main")
    .getByRole("region", { name: "Sign out" })
    .getByRole("button", { name: "Sign out" })
    .click()
  await expect(other).toHaveURL("/")
  await other.close()

  await payHeldCheckout(page)
  await expect(page).toHaveURL(/\/login\?next=%2Forder%2Fconfirmed%2Fpending%3Fattempt%3Dpa_/)
  await expectPageHeading(page, "Sign in")
  const signInAddress = page.url()
  const attemptId = signInAddress.split("%3D")[1]!
  const main = page.getByRole("main")
  const title = main.getByText("We're checking your payment.", { exact: true })
  await expect(title).toBeVisible()
  await expect(
    main.getByText("Sign in to see your order, and don't pay again.", { exact: true })
  ).toBeVisible()
  await expectAccessible(page)
  await expectNoOverflow(page)

  // What says so is the attempt's id alone, for an hour, and no script reads it.
  const mark = (await context.cookies()).find((cookie) => cookie.name === "ak_paying")
  expect(mark).toMatchObject({ value: attemptId, httpOnly: true, sameSite: "Lax", path: "/" })
  expect(Math.abs(mark!.expires - accepted / 1_000 - 3_600)).toBeLessThan(120)
  expect(await page.evaluate(() => document.cookie)).not.toContain("ak_paying")

  // The same address in another browser is Sign in as ever.
  const elsewhere = await browser.newContext({ baseURL })
  try {
    const theirs = await elsewhere.newPage()
    await theirs.goto(signInAddress)
    await expectPageHeading(theirs, "Sign in")
    await expect(theirs.getByRole("main").getByLabel("Email")).toBeVisible()
    await expect(theirs.getByText("We're checking your payment.")).toHaveCount(0)
  } finally {
    await elsewhere.close()
  }

  // A wrong password has its own words, and nothing stands over them.
  const typedPassword = main.getByLabel("Password", { exact: true })
  await main.getByLabel("Email").fill(email)
  await typedPassword.fill("not the password")
  await main.getByRole("button", { name: "Sign in" }).click()
  await expect(page).toHaveURL(/\/login\?error=invalid_credentials&next=/)
  await expect(typedPassword).toHaveAccessibleDescription(
    "That email and password don't match. Try again, or set a new password."
  )
  await expect(title).toHaveCount(0)

  await typedPassword.fill(password)
  await main.getByRole("button", { name: "Sign in" }).click()
  expect(await expectConfirmingState(page)).toBe(attemptId)
  expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain("ak_paying")
  await confirmOnBackend(context, attemptId, signedFieldsOf(orderId))
  const number = await expectConfirmation(page, email)
  await expectOneEmail(email, number)
})

test("once Checkout returns paid Pay says Confirming payment with the hold bar kept, and a confirm that gets no answer waits for the connection, then goes to the payment-confirming state, which opens the order", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL })
  await installCheckoutFakes(context, "hold")
  const page = await context.newPage()
  try {
    const email = await checkoutFrom(page, PIECE)
    await fillAddress(page)
    const main = page.getByRole("main")
    const confirm = await holdConfirm(page)
    await payButton(page).click()
    await expect.poll(async () => (await openedOrders(page)).length).toBe(1)
    const [orderId = ""] = await openedOrders(page)
    await expect(holdBar(page)).toContainText("while you pay")

    // The shopper pays in Checkout; the store's confirm is slow to answer.
    await payHeldCheckout(page)
    await confirm.arrived
    await expectConfirmingPayment(page)
    await expectAccessible(page)

    // The connection drops with the confirm unanswered: no error, and the
    // page keeps saying the payment is being confirmed until it is online.
    await context.setOffline(true)
    try {
      await confirm.route().abort("internetdisconnected")
      await expect(page).toHaveURL(/\/checkout$/)
      await expectConfirmingPayment(page)
      await expect(main.getByText(UNANSWERED)).toHaveCount(0)
    } finally {
      await context.setOffline(false)
    }

    // Online again, the payment-confirming state takes over, and opens the
    // order once the store settles the payment.
    const attemptId = await expectConfirmingState(page)
    await confirmOnBackend(context, attemptId, signedFieldsOf(orderId))
    const number = await expectConfirmation(page, email)
    await expectOneEmail(email, number)
  } finally {
    await context.close()
  }
})

test.describe("on a phone", () => {
  test("once Checkout returns paid Pay says Confirming payment with the hold bar kept, and a confirm past its wait goes to the payment-confirming state, which opens the order", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 360, height: 740 },
      isMobile: true,
      hasTouch: true,
    })
    await installCheckoutFakes(context, "hold")
    const page = await context.newPage()
    await page.clock.install()
    try {
      const email = await checkoutFrom(page, PHONE_PIECE)
      await fillAddress(page)
      const confirm = await holdConfirm(page)
      await payButton(page).click()
      await expect.poll(async () => (await openedOrders(page)).length).toBe(1)
      const [orderId = ""] = await openedOrders(page)
      await expect(holdBar(page)).toContainText("Nobody else can buy them while you pay.")

      // The shopper pays in Checkout; the store's confirm is slow to answer.
      // (Axe runs on the busy form in the 1280 px journey: here the wait's
      // ten seconds run on the clock, and a slow check could outlast them.)
      await payHeldCheckout(page)
      await confirm.arrived
      await expectConfirmingPayment(page)
      await expectNoOverflow(page)

      // Still unanswered past its wait, the page goes to the
      // payment-confirming state, which opens the order once the store
      // settles the payment.
      await page.clock.fastForward(10_000)
      const attemptId = await expectConfirmingState(page)
      await confirm
        .route()
        .abort()
        .catch(() => {})
      await expectAccessible(page)
      await expectNoOverflow(page)
      await confirmOnBackend(context, attemptId, signedFieldsOf(orderId))
      const number = await expectConfirmation(page, email)
      await expectOneEmail(email, number)
    } finally {
      await context.close()
    }
  })
})
