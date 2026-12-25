import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"

import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

import { adminApi, stockOf } from "../admin-api"
import { expectAccessible, expectNoOverflow, expectPageHeading } from "../browse/checks"
import { addSessionCookie, freshMobile, registerCiShopper, signInShopper } from "../ci-shopper"
import {
  BACKEND,
  CLIENT_IP_HEADER,
  STOREFRONT,
  TURNSTILE_TEST_TOKEN,
  TURNSTILE_TOKEN_HEADER,
  freshAddress,
  publishableKey,
} from "../stack/addresses"
import { installCheckoutFakes, installTurnstileFake } from "./fakes"

// The payment limits as a shopper meets them (ADR 0195), the store's own cases: a bag of more pieces than
// one online order can have, and an account with as many cash orders on their way as it can. Each says so
// before a press, on the page that knows it, with the other way to pay still open. The cases buy a piece
// that no other case reads, and give it stock enough through Admin.

const PIECE = "white-geometric-spectacle-case"

/** The repo's root, where compose.yaml names the stack's Postgres. */
const ROOT = path.resolve(__dirname, "../../..")
const run = promisify(execFile)

type Json = Record<string, unknown>

/** Where a bag goes: a PIN code whose courier takes cash at the fake Shiprocket, and one whose doesn't. */
const KOLKATA = { city: "Kolkata", province: "in-wb", postal_code: "700029" }
const GUWAHATI = { city: "Guwahati", province: "in-as", postal_code: "781001" }

/**
 * Moves these bags' holds back in the stack's database, as hold.spec.ts ends one: the backend counts them
 * by their deadlines, and takes no more than three an hour.
 */
async function moveHoldsBack(bags: readonly string[], minutes: number) {
  for (const id of bags) expect(id).toMatch(/^cart_[0-9A-Z]{26}$/)
  const named = bags.map((id) => `'${id}'`).join(", ")
  const set = `expires_at = expires_at - interval '${minutes} minutes'`
  const psql = ["psql", "--username=postgres", "--dbname=artisankatha_e2e", "--set=ON_ERROR_STOP=1"]
  const command = `--command=UPDATE payment_attempt SET ${set} WHERE cart_id IN (${named})`
  await run("docker", ["compose", "exec", "-T", "postgres", ...psql, command], { cwd: ROOT })
}

/** A new shopper's calls to the Store API, as the storefront's server makes them. */
async function newShopper(request: APIRequestContext) {
  const token = await signInShopper(request, await registerCiShopper(request))
  const headers = {
    "x-publishable-api-key": publishableKey(),
    authorization: `Bearer ${token}`,
    [TURNSTILE_TOKEN_HEADER]: TURNSTILE_TEST_TOKEN,
  }
  const store = async <T = Json>(path: string, data?: Json): Promise<T> => {
    const options = { headers: { ...headers, [CLIENT_IP_HEADER]: freshAddress() } }
    const url = `${BACKEND}${path}`
    const response = data
      ? await request.post(url, { ...options, data })
      : await request.get(url, options)
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true)
    return (await response.json()) as T
  }

  /** A bag of so many of the piece, ready to pay for: its id, and its total in rupees. */
  async function bag(quantity: number, place: Partial<typeof KOLKATA> = {}) {
    const { regions } = await store<{ regions: { id: string }[] }>("/store/regions")
    const { products } = await store<{ products: { variants: { id: string }[] }[] }>(
      `/store/products?handle=${PIECE}&fields=variants.id`
    )
    const items = [{ variant_id: products[0]!.variants[0]!.id, quantity }]
    const region_id = regions[0]!.id
    const { cart } = await store<{ cart: { id: string } }>("/store/carts", { region_id, items })
    const shipping_address = {
      ...{ first_name: "Asha", last_name: "Sen", phone: `+91${freshMobile()}` },
      ...{ address_1: "12 Lake Road", address_2: "Southern Avenue", country_code: "in" },
      ...{ ...KOLKATA, ...place },
      metadata: { v: 1, landmark: null },
    }
    await store(`/store/carts/${cart.id}`, { shipping_address })
    const { shipping_options } = await store<{ shipping_options: { id: string }[] }>(
      `/store/shipping-options?cart_id=${cart.id}`
    )
    const option_id = shipping_options[0]!.id
    const { cart: delivered } = await store<{ cart: { total: number } }>(
      `/store/carts/${cart.id}/shipping-methods`,
      { option_id }
    )
    return { id: cart.id, total: delivered.total }
  }

  /** The bags whose holds nobody paid for, so that each new one moves the earlier ones on. */
  const bags: string[] = []
  return {
    bag,
    /** A cash order of one of the piece. */
    async cashOrder() {
      const { id, total } = await bag(1)
      const body = { provider: "cod", total_paise: Math.round(total * 100) }
      await store(`/store/carts/${id}/payment-attempts`, body)
    },
    /** Pay pressed for a bag on another device, so many times, its window left open: when its hold ends. */
    async openPayment({ id, total }: Awaited<ReturnType<typeof bag>>, presses = 1): Promise<Date> {
      const body = { provider: "razorpay", total_paise: Math.round(total * 100) }
      const attempts: { expires_at: string }[] = []
      for (let at = 0; at < presses; at += 1) {
        attempts.push(await store(`/store/carts/${id}/payment-attempts`, body))
      }
      return new Date(attempts[0]!.expires_at)
    },
    /** A press of Pay that nobody pays, so many minutes ago by the backend's clock. */
    async unpaidHold(minutes = 90) {
      const { id, total } = await bag(1)
      const body = { provider: "razorpay", total_paise: Math.round(total * 100) }
      await store(`/store/carts/${id}/payment-attempts`, body)
      bags.push(id)
      await moveHoldsBack(bags, minutes)
    },
    /** Signs the page's browser in as the shopper, with this bag. */
    async open(page: Page, cartId: string) {
      await addSessionCookie(page.context(), token)
      const cookie = { url: STOREFRONT, httpOnly: true, sameSite: "Lax" } as const
      await page.context().addCookies([{ ...cookie, name: "ak_cart", value: cartId }])
    },
  }
}

test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: BACKEND })
  await (await stockOf(await adminApi(request), PIECE)).set(60)
  await request.dispose()
})

const option = (page: Page, name: string) =>
  page.getByRole("main").getByRole("radio", { name, exact: true })

test("a bag of twelve pieces hears that an online order takes ten, in the bag and at the checkout", async ({
  page,
}) => {
  const shopper = await newShopper(page.request)
  // Twelve at ₹500 come to ₹6,000, past what cash on delivery takes.
  await shopper.open(page, (await shopper.bag(12)).id)
  const main = page.getByRole("main")
  const rule = "An order paid online can have up to 10 pieces."
  const next = "Your bag has 12, so take 2 out and order them once this one is placed."

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/bag")
  await expectPageHeading(page, "Your bag")
  await expect(main.getByText(rule)).toBeVisible()
  await expect(main.getByText(next)).toBeVisible()
  const checkout = main.getByRole("button", { name: "Checkout" }).filter({ visible: true })
  await expect(checkout).toHaveAttribute("aria-disabled", "true")
  await expect(checkout).toHaveAccessibleDescription(`${rule} ${next}`)
  await expectNoOverflow(page)
  await expectAccessible(page)

  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(main.getByText(`${rule} ${next}`)).toBeVisible()
  await expect(main.getByRole("button", { name: /^(Pay|Place order)/ })).toHaveCount(0)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("an account whose payments didn't go through reads from when it can pay online again, and orders in cash", async ({
  page,
}) => {
  await installTurnstileFake(page.context())
  const shopper = await newShopper(page.request)
  for (let hold = 0; hold < 6; hold += 1) await shopper.unpaidHold()
  await shopper.open(page, (await shopper.bag(1)).id)
  const main = page.getByRole("main")

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  const online = option(page, "Pay online")
  await expect(online).toHaveAttribute("aria-disabled", "true")
  await expect(online).not.toBeChecked()
  await expect(online).toHaveAccessibleDescription(
    /^We can hold pieces for you 6 times a day while you pay\. You can pay online again from \d{1,2}(:\d{2})? [ap]m( tomorrow)?\.$/
  )
  await expect(option(page, "Cash on delivery")).toBeChecked()
  await expectNoOverflow(page)
  await expectAccessible(page)

  await main.getByRole("button", { name: "Place order" }).click()
  await expectPageHeading(page, /^Order AK-\d+$/)
})

/** What Pay says after three unpaid holds in an hour, with the time in the first group. */
const PAUSED =
  /^We can hold pieces for you 3 times an hour while you pay\. You can pay online again from (\d{1,2}(?::\d{2})? [ap]m(?: tomorrow)?), or choose cash on delivery now\.$/
const PAUSED_WITHOUT_CASH =
  /^We can hold pieces for you 3 times an hour while you pay\. You can pay online again from (\d{1,2}(?::\d{2})? [ap]m(?: tomorrow)?)\.$/

/** An instant on the clock in India, as the page writes it: "8:05 pm". */
function clockInIndia(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-IN", {
    ...{ timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true },
  }).formatToParts(at)
  const part = (type: string) => parts.find((one) => one.type === type)!.value
  const minute = part("minute") === "00" ? "" : `:${part("minute")}`
  return `${part("hour")}${minute} ${part("dayPeriod").toLowerCase()}`
}

/** The clock in India so many minutes from now, as the page writes it, and a minute either side of it. */
const timesAround = (minutes: number) =>
  [-1, 0, 1, 2].map((more) => clockInIndia(new Date(Date.now() + (minutes + more) * 60_000)))

test("an account whose payments failed three times within the hour is told to wait at Pay, and orders in cash at once", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  // They began 45, 30 and 15 minutes ago, so the first is an hour old in 15.
  for (let hold = 0; hold < 3; hold += 1) await shopper.unpaidHold(15)
  await shopper.open(page, (await shopper.bag(1)).id)
  const main = page.getByRole("main")

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(option(page, "Pay online")).toBeChecked()
  await main.getByRole("button", { name: /^Pay ₹/ }).click()
  const words = main.getByText(PAUSED)
  await expect(words).toBeVisible()
  const [, from] = PAUSED.exec((await words.textContent())!)!
  expect(timesAround(15)).toContain(from!.replace(" tomorrow", ""))
  await expect(page.locator("[data-hold-bar]")).toHaveCount(0)

  const cash = option(page, "Cash on delivery")
  await expect(cash).not.toHaveAttribute("aria-disabled", "true")
  await cash.check()
  await expectNoOverflow(page)
  await expectAccessible(page)
  await main.getByRole("button", { name: "Place order" }).click()
  await expectPageHeading(page, /^Order AK-\d+$/)
})

test("an account that pauses so isn't sent to cash on delivery where the courier takes none", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  for (let hold = 0; hold < 3; hold += 1) await shopper.unpaidHold(15)
  await shopper.open(page, (await shopper.bag(1, GUWAHATI)).id)
  const main = page.getByRole("main")

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await main.getByRole("button", { name: /^Pay ₹/ }).click()
  await expect(main.getByText(PAUSED_WITHOUT_CASH)).toBeVisible()
  await expect(main.getByText(/choose cash on delivery now/)).toHaveCount(0)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

/** What a press says while the shopper pays for another bag, with the time in the first group. */
const ANOTHER_OPEN =
  /^You have another payment open\. Finish it, or try again after (\d{1,2}(?::\d{2})? [ap]m)(?: tomorrow)?\.$/

test("a shopper with a payment open for another bag reads until when, at Pay and at Place order, and orders once it is over", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  const other = await shopper.bag(1)
  const ends = await shopper.openPayment(other)
  // The minute that the hold ends in is over at the next one.
  const over = clockInIndia(new Date(Math.ceil(ends.getTime() / 60_000) * 60_000))
  await shopper.open(page, (await shopper.bag(1)).id)
  const main = page.getByRole("main")
  await page.setViewportSize({ width: 360, height: 740 })

  for (const [way, button] of [
    ["Pay online", /^Pay ₹/],
    ["Cash on delivery", "Place order"],
  ] as const) {
    await page.goto("/checkout")
    await expectPageHeading(page, "Check out")
    await option(page, way).check()
    await main.getByRole("button", { name: button }).click()
    const words = main.getByText(ANOTHER_OPEN)
    await expect(words).toBeVisible()
    expect(ANOTHER_OPEN.exec((await words.textContent())!)![1]).toBe(over)
    // Nothing is held for this bag, and its page closes neither way to pay.
    await expect(page.locator("[data-hold-bar]")).toHaveCount(0)
    await expect(option(page, "Pay online")).not.toHaveAttribute("aria-disabled", "true")
    await expect(option(page, "Cash on delivery")).not.toHaveAttribute("aria-disabled", "true")
    await expectNoOverflow(page)
    await expectAccessible(page)
  }

  await moveHoldsBack([other.id], 10)
  await main.getByRole("button", { name: "Place order" }).click()
  await expectPageHeading(page, /^Order AK-\d+$/)
})

test("a bag that Pay was pressed for ten times in ten minutes still reads of a lot of tries", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  const bag = await shopper.bag(1)
  await shopper.openPayment(bag, 10)
  await shopper.open(page, bag.id)
  const main = page.getByRole("main")

  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await main.getByRole("button", { name: /^Pay ₹/ }).click()
  await expect(
    main.getByText("That's a lot of tries. Wait up to 10 minutes, then try again.")
  ).toBeVisible()
  await expect(main.getByText(/another payment open/)).toHaveCount(0)
})

test("a press that leaves neither way to pay takes its button away, and the focus goes to when paying online opens again", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  for (let order = 0; order < 3; order += 1) await shopper.cashOrder()
  for (let hold = 0; hold < 5; hold += 1) await shopper.unpaidHold()
  await shopper.open(page, (await shopper.bag(1)).id)
  const main = page.getByRole("main")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(option(page, "Pay online")).toBeChecked()

  // The sixth, on the shopper's other phone.
  await shopper.unpaidHold()
  await main.getByRole("button", { name: /^Pay ₹/ }).click()

  const words = main.getByText(/^We can hold pieces for you 6 times a day while you pay\. You can/)
  await expect(words).toBeFocused()
  await expect(main.getByRole("radio", { name: "Pay online" })).toHaveCount(0)
  await expect(main.getByRole("button", { name: /^(Pay|Place order)/ })).toHaveCount(0)
  await expect(main.getByText(/pay online for this one/)).toHaveCount(0)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("an account with three cash orders on their way reads why the fourth can't be cash, and pays online", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  for (let order = 0; order < 3; order += 1) await shopper.cashOrder()
  await shopper.open(page, (await shopper.bag(1)).id)

  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  const cash = option(page, "Cash on delivery")
  await expect(cash).toHaveAttribute("aria-disabled", "true")
  await expect(cash).toHaveAccessibleDescription(
    "Up to 3 cash on delivery orders can be on their way to one account or mobile number. Please pay online for this one, or choose cash again once one has arrived."
  )
  await expect(option(page, "Pay online")).toBeChecked()
  await page
    .getByRole("main")
    .getByRole("button", { name: /^Pay ₹/ })
    .click()
  await expect(page.locator("[data-hold-bar]")).toBeVisible()
})
