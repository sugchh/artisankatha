import type { BrowserContext, Page } from "@playwright/test"

import { FAKES } from "../stack/addresses"

// The browser-side fakes of the checkout journeys (04 F.1, F.8, F.9; ADR-37):
// Razorpay's `checkout.js` and Cloudflare's Turnstile `api.js` are served by
// Playwright in place of the real scripts, so no journey leaves the stack.
// The fake Checkout plays the shopper: it pays the attempt's order at the
// Razorpay fake of the stack (tests/fakes/razorpay, published on the runner's
// loopback) through a binding Playwright exposes, then calls the page's
// handler with the signed fields; or it closes without paying; or it stays
// open until the test pays or closes it (`hold`), so the bag can change, or be
// paid for, in another tab meanwhile; or, in redirect mode, it opens the fake's redirect page, which
// posts the fields to the storefront's return handler as Razorpay would, a
// cross-site POST that carries only the SameSite=None attempt cookie
// (ADR-236). The fields each payment was signed with are kept, so a journey
// whose confirm never reached the store can settle the attempt with them,
// as a late handler would (ADR-338). The fake Turnstile hands the page the
// test widget's token, which the backend's test secret vouches for.

export const RAZORPAY_FAKE = `${FAKES}/razorpay`
export const CHECKOUT_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js"
export const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js"

export type CheckoutScenario = "success" | "dismiss" | "hold" | "redirect"

const FAKE_CHECKOUT_JS = `
window.__razorpayOpened = [];
window.Razorpay = class {
  constructor(options) { this.options = options }
  open() {
    const o = this.options
    window.__razorpayOpened.push({ key: o.key, amount: o.amount, currency: o.currency, order_id: o.order_id, timeout: o.timeout, prefill: o.prefill, theme: o.theme, callback_url: o.callback_url, redirect: o.redirect })
    const scenario = window.__razorpayScenario || "success"
    if (scenario === "dismiss") { setTimeout(() => o.modal.ondismiss(), 50); return }
    if (scenario === "hold") {
      window.__payHeldCheckout = () => window.__payAtFake(o.order_id).then((handler) => o.handler(handler))
      window.__closeHeldCheckout = () => o.modal.ondismiss()
      return
    }
    if (o.redirect && o.callback_url) {
      const url = new URL("${RAZORPAY_FAKE}/_fake/checkout/redirect")
      url.searchParams.set("order_id", o.order_id)
      url.searchParams.set("callback_url", o.callback_url)
      url.searchParams.set("scenario", "paid")
      window.location.assign(url.toString())
      return
    }
    window.__payAtFake(o.order_id).then((handler) => o.handler(handler))
  }
}
`

const FAKE_TURNSTILE_JS = `
window.turnstile = {
  render(container, options) {
    container.setAttribute("data-fake-turnstile", "rendered")
    setTimeout(() => options.callback("XXXX.DUMMY.TOKEN.XXXX"), 0)
    return "fake-widget"
  },
  reset() {},
  remove() {},
}
`

/** The fields Checkout's handler was given for each order paid, by Razorpay order id. */
const signedFields = new Map<string, Readonly<Record<string, string>>>()

/** Pays the order at the stack's Razorpay fake and answers Checkout's handler fields. */
export async function payAtFake(orderId: string) {
  const response = await fetch(`${RAZORPAY_FAKE}/_fake/orders/${orderId}/pay`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scenario: "paid" }),
  })
  if (!response.ok) throw new Error(`the Razorpay fake answered ${response.status}`)
  const { handler } = (await response.json()) as { handler: Record<string, string> }
  signedFields.set(orderId, handler)
  return handler
}

/** The signed fields the fake Checkout handed the page for the order, once it has paid it. */
export function signedFieldsOf(orderId: string): Readonly<Record<string, string>> {
  const fields = signedFields.get(orderId)
  if (!fields) throw new Error(`the fake Checkout has not paid ${orderId}`)
  return fields
}

/** Lists each request the page makes to Cloudflare's challenge host, as it makes it. */
export function recordCloudflare(page: Page): string[] {
  const requests: string[] = []
  page.on("request", (request) => {
    if (new URL(request.url()).hostname === "challenges.cloudflare.com")
      requests.push(request.url())
  })
  return requests
}

/** Serves the fake Turnstile to every page of the context: Register's check, and the checkout's. */
export async function installTurnstileFake(context: BrowserContext) {
  await context.route(`${TURNSTILE_SCRIPT}*`, (route) =>
    route.fulfill({ contentType: "application/javascript", body: FAKE_TURNSTILE_JS })
  )
}

/** Serves the two fake scripts and the paying binding to every page of the context. */
export async function installCheckoutFakes(context: BrowserContext, scenario: CheckoutScenario) {
  await context.route(CHECKOUT_SCRIPT, (route) =>
    route.fulfill({ contentType: "application/javascript", body: FAKE_CHECKOUT_JS })
  )
  await installTurnstileFake(context)
  await context.exposeFunction("__payAtFake", payAtFake)
  await context.addInitScript((value: string) => {
    ;(window as Window & { __razorpayScenario?: string }).__razorpayScenario = value
  }, scenario)
}

/** What the fake Checkout records of the options the page opened it with. */
export type OpenedCheckout = Readonly<{
  key: string
  amount: number
  currency: string
  order_id: string
  timeout?: number
  prefill?: Readonly<Record<string, string>>
  theme?: Readonly<{ color: string }>
  callback_url?: string
  redirect?: boolean
}>

/** What the page opened Checkout with, in order. */
export function openedCheckouts(page: Page): Promise<OpenedCheckout[]> {
  return page.evaluate(
    () => (window as Window & { __razorpayOpened?: OpenedCheckout[] }).__razorpayOpened ?? []
  )
}

/** A Razorpay order as the fake holds it, with its payments and its refunds. */
export type FakeOrder = Readonly<{
  order: Readonly<{ id: string; amount: number; status: string }>
  payments: readonly Readonly<{ id: string; status: string }>[]
  refunds: readonly unknown[]
}>

/** Reads an order at the fake. Throws for an order the fake never made. */
export async function fakeOrder(orderId: string): Promise<FakeOrder> {
  const response = await fetch(`${RAZORPAY_FAKE}/_fake/orders/${orderId}`)
  if (!response.ok) throw new Error(`the Razorpay fake answered ${response.status} for ${orderId}`)
  return (await response.json()) as FakeOrder
}

/** The shopper pays in the Checkout the `hold` scenario keeps open. */
export function payHeldCheckout(page: Page) {
  return page.evaluate(() =>
    (window as Window & { __payHeldCheckout?: () => Promise<void> }).__payHeldCheckout?.()
  )
}

/** The shopper closes the Checkout that the `hold` scenario keeps open, and pays nothing in it. */
export async function closeHeldCheckout(page: Page) {
  const close = () => {
    const held = window as Window & { __closeHeldCheckout?: () => void }
    held.__closeHeldCheckout?.()
    return held.__closeHeldCheckout !== undefined
  }
  if (!(await page.evaluate(close))) throw new Error("the fake Checkout isn't open")
}

/**
 * Razorpay down for the order's payments once `after` more reads of them were answered, slower than the
 * checkout may wait, or back up (the fake's outage control).
 */
export async function razorpayReads(orderId: string, reads: "down" | "slow" | "up", after = 0) {
  const response = await fetch(`${RAZORPAY_FAKE}/_fake/orders/${orderId}/outage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reads, after }),
  })
  if (!response.ok) throw new Error(`the Razorpay fake answered ${response.status} for ${orderId}`)
}
