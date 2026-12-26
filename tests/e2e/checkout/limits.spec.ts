import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

import { adminApi, stockOf } from "../admin-api"
import { expectAccessible, expectNoOverflow, expectPageHeading } from "../browse/checks"
import { BACKEND } from "../stack/addresses"
import { CHECKOUT_SCRIPT, installCheckoutFakes, installTurnstileFake } from "./fakes"
import { GUWAHATI, KOLKATA, moveHoldsBack, shopperOf } from "./shopper"

// The payment limits as a shopper meets them (ADR 0195), the store's own cases: a bag of more pieces than
// one online order can have, and an account with as many cash orders on their way as it can. Each says so
// before a press, on the page that knows it, with the other way to pay still open. The cases buy a piece
// that no other case reads, and give it stock enough through Admin.

const PIECE = "white-geometric-spectacle-case"

/** A new shopper of this file's, whose bags hold its piece. */
const newShopper = (request: APIRequestContext) => shopperOf(request, PIECE)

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

/** From when paying online goes on after three unpaid holds in an hour, with the time in the first group. */
const PAUSE = String.raw`We can hold pieces for you 3 times an hour while you pay\. You can pay online again from (\d{1,2}(?::\d{2})? [ap]m(?: tomorrow)?)`
/** What the checkout says of the pause before a press, and what a press that it refused says. */
const PAUSED = new RegExp(`^${PAUSE}\\.$`)
const PAUSED_AT_PAY = new RegExp(`^${PAUSE}, or choose cash on delivery now\\.$`)

/** Cash's own reasons, in words that send the shopper nowhere. */
const CASH_ORDERS =
  "Up to 3 cash on delivery orders can be on their way to one account or mobile number."
const NO_COURIER = "Cash on delivery isn't available at this PIN code."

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

/** Holds the time that the pause's words name to so many minutes from now. */
function expectOpensIn(minutes: number, words: string, said: RegExp) {
  const [, from] = said.exec(words)!
  expect(timesAround(minutes)).toContain(from!.replace(" tomorrow", ""))
}

/** Neither way to pay is there to choose or to press, and no sentence sends the shopper to one. */
async function expectNoWayToPay(page: Page) {
  const main = page.getByRole("main")
  await expect(main.getByRole("radio", { name: /^(Pay online|Cash on delivery)$/ })).toHaveCount(0)
  await expect(main.getByRole("button", { name: /^(Pay|Place order)/ })).toHaveCount(0)
  await expect(main.getByText(/pay online(\.| for)|paying online|choose cash/i)).toHaveCount(0)
}

test("an account whose payments failed three times within the hour reads from when it can pay online, before any press, and orders in cash at once", async ({
  page,
}) => {
  await installTurnstileFake(page.context())
  const shopper = await newShopper(page.request)
  // They began 45, 30 and 15 minutes ago, so the first is an hour old in 15.
  for (let hold = 0; hold < 3; hold += 1) await shopper.unpaidHold(15)
  await shopper.open(page, (await shopper.bag(1)).id)
  const main = page.getByRole("main")

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  const online = option(page, "Pay online")
  await expect(online).toHaveAttribute("aria-disabled", "true")
  await expect(online).not.toBeChecked()
  await expect(online).toHaveAccessibleDescription(PAUSED)
  expectOpensIn(15, (await main.getByText(PAUSED).textContent())!, PAUSED)

  const cash = option(page, "Cash on delivery")
  await expect(cash).not.toHaveAttribute("aria-disabled", "true")
  await expect(cash).toBeChecked()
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
  await expect(main.getByText(new RegExp(`^${PAUSE}\\. ${NO_COURIER}$`))).toBeVisible()
  await expectNoWayToPay(page)
  // Another PIN code can open cash, so its field stays.
  await expect(main.getByLabel("PIN code")).toHaveValue(GUWAHATI.postal_code)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

/** Why neither way to pay is open, to an account with three cash orders and three unpaid holds of the hour. */
const NEITHER = new RegExp(`^${PAUSE}\\. ${CASH_ORDERS}$`)

test("an account with three cash orders on their way and three unpaid holds in the hour reads why for each, and when paying online opens again, before any press", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  for (let order = 0; order < 3; order += 1) await shopper.cashOrder()
  for (let hold = 0; hold < 3; hold += 1) await shopper.unpaidHold(15)
  await shopper.open(page, (await shopper.bag(1)).id)
  const main = page.getByRole("main")

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  const words = main.getByText(NEITHER)
  await expect(words).toBeVisible()
  expectOpensIn(15, (await words.textContent())!, NEITHER)
  await expectNoWayToPay(page)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test("a press that closes the last way to pay leaves the page as it opens after it, for Pay and for Place order", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  await page.setViewportSize({ width: 390, height: 844 })
  const main = page.getByRole("main")
  // What fills the limit, on the shopper's other phone, while this page stands open.
  for (const [way, button, cashOrders, holds] of [
    ["Pay online", /^Pay ₹/, 3, 2],
    ["Cash on delivery", "Place order", 2, 3],
  ] as const) {
    const shopper = await newShopper(page.request)
    for (let order = 0; order < cashOrders; order += 1) await shopper.cashOrder()
    for (let hold = 0; hold < holds; hold += 1) await shopper.unpaidHold(15)
    await shopper.open(page, (await shopper.bag(1)).id)
    await page.goto("/checkout")
    await expectPageHeading(page, "Check out")
    await expect(option(page, way)).toBeChecked()

    if (way === "Pay online") await shopper.unpaidHold(15)
    else await shopper.cashOrder()
    await main.getByRole("button", { name: button }).click()

    const words = main.getByText(NEITHER)
    await expect(words).toBeFocused()
    await expectNoWayToPay(page)
    const said = await words.textContent()
    await page.reload()
    await expect(words).toHaveText(said!)
    await expectNoWayToPay(page)
  }
})

test("a press that the hour's pause refuses names cash on delivery, which the page then has chosen", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  for (let hold = 0; hold < 2; hold += 1) await shopper.unpaidHold(15)
  await shopper.open(page, (await shopper.bag(1)).id)
  const main = page.getByRole("main")

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(option(page, "Pay online")).toBeChecked()
  // The third, on the shopper's other phone.
  await shopper.unpaidHold(15)
  await main.getByRole("button", { name: /^Pay ₹/ }).click()
  const words = main.getByText(PAUSED_AT_PAY)
  await expect(words).toBeVisible()
  expectOpensIn(15, (await words.textContent())!, PAUSED_AT_PAY)
  await expect(page.locator("[data-hold-bar]")).toHaveCount(0)

  // The card says what it says when the page opens.
  const online = option(page, "Pay online")
  await expect(online).toHaveAccessibleDescription(PAUSED)
  const card = await main.getByText(PAUSED).textContent()
  await expect(option(page, "Cash on delivery")).toBeChecked()
  await expectNoOverflow(page)
  await expectAccessible(page)
  await page.reload()
  await expect(online).toHaveAccessibleDescription(card!)
  await main.getByRole("button", { name: "Place order" }).click()
  await expectPageHeading(page, /^Order AK-\d+$/)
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

test("an account with three cash orders on their way isn't sent to pay online while its payment for another bag is open, the hour's third", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  for (let order = 0; order < 3; order += 1) await shopper.cashOrder()
  for (let hold = 0; hold < 2; hold += 1) await shopper.unpaidHold(15)
  await shopper.openPayment(await shopper.bag(1))
  await shopper.open(page, (await shopper.bag(1)).id)

  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(option(page, "Cash on delivery")).toHaveAccessibleDescription(CASH_ORDERS)
  // The page can't tell which bag the payment is for, and that bag's own Pay answers it.
  await expect(option(page, "Pay online")).toBeChecked()
  await page
    .getByRole("main")
    .getByRole("button", { name: /^Pay ₹/ })
    .click()
  await expect(page.getByRole("main").getByText(ANOTHER_OPEN)).toBeVisible()
})

test("a payment window that doesn't open names cash on delivery only where the bag can have it", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  await page.context().route(CHECKOUT_SCRIPT, (route) => route.abort())
  const main = page.getByRole("main")
  const blocked = "The payment window didn't open, so nothing is ordered. Try again"

  for (const [place, words] of [
    [KOLKATA, `${blocked}, or choose cash on delivery.`],
    [GUWAHATI, `${blocked}.`],
  ] as const) {
    const shopper = await newShopper(page.request)
    await shopper.open(page, (await shopper.bag(1, place)).id)
    await page.goto("/checkout")
    await expectPageHeading(page, "Check out")
    await main.getByRole("button", { name: /^Pay ₹/ }).click()
    await expect(main.getByText(words, { exact: true })).toBeVisible()
  }
})
