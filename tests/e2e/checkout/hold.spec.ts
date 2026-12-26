import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"

import {
  expect,
  request as newRequest,
  test,
  type BrowserContext,
  type Page,
} from "@playwright/test"

import { adminApi, stockOf } from "../admin-api"
import {
  expectAccessible,
  expectNoOverflow,
  expectPageHeading,
  headerRow,
  scrollPaddingTop,
} from "../browse/checks"
import { BACKEND } from "../stack/addresses"
import { installCheckoutFakes, openedCheckouts } from "./fakes"
import { checkoutFrom, fillAddress, holdBar, openedOrders, payButton } from "./journey"

// The payment hold (ADR 0137), from the old store's checkout.spec.ts: its hold journeys at 1,280 px
// and on a phone, and its two shoppers. Pay holds the pieces for 10 minutes, and the bar at the top
// of the checkout counts them down while the fake Razorpay window is closed without paying. On
// Playwright's clock the hold warns, then runs out into its dialog, whose Try paying again starts a
// new attempt once the backend's hold has run out too, and whose Escape goes back to the bag. A
// second shopper reads Temporarily reserved on the piece's page while the first one's hold runs.
//
// The store's own changes to the old journeys: the checkout has no phone buy bar yet (slice 60), so
// Pay is read in the form; the header's row doesn't pin under the bar, so its place is read at the
// top of the page alone; a closed window says the store's own words; and each journey signs a
// shopper of its own in, and holds a diary that no other case reads.
//
// The 10 minutes aren't shortened. Playwright's clock moves the browser on, and the backend's hold
// is its attempt's deadline compared with the backend's own clock, so the journey moves the deadline
// to now in the stack's database, which is what the 10 minutes passing does. The old journey did
// the same.

const HOLD_PIECE = "/products/colourful-circle-pattern-diary"
const PHONE_PIECE = "/products/cream-brown-geometric-diary"
const CONTESTED = { handle: "colourful-compass-pattern-diary" }
const CONTESTED_PATH = `/products/${CONTESTED.handle}`

/** The repo's root, where compose.yaml names the stack's Postgres. */
const ROOT = path.resolve(__dirname, "../../..")
const run = promisify(execFile)

/** What a closed window leaves under Pay. */
const CLOSED =
  "You closed the payment window. If you haven't paid in another tab, press Pay to open it again."

/** The seconds the hold bar's count shows. */
async function holdSecondsShown(page: Page) {
  const [minutes = 0, seconds = 0] = (await holdBar(page).locator(".tabular-nums").textContent())!
    .split(":")
    .map(Number)
  return minutes * 60 + seconds
}

/** Moves the browser's clock on until the bar shows `left` seconds; -1 runs the hold out. */
async function runHoldTo(page: Page, left: number) {
  await page.clock.fastForward(((await holdSecondsShown(page)) - left) * 1000)
}

/**
 * Runs the cart's hold out on the backend too, as the 10 minutes passing would: its attempt's
 * deadline becomes now in the stack's database.
 */
async function runHoldOutOnBackend(context: BrowserContext) {
  const cart = (await context.cookies()).find((cookie) => cookie.name === "ak_cart")?.value ?? ""
  expect(cart).toMatch(/^cart_[0-9A-Z]{26}$/)
  await run(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "--username=postgres",
      "--dbname=artisankatha_e2e",
      "--set=ON_ERROR_STOP=1",
      `--command=UPDATE payment_attempt SET expires_at = now() WHERE cart_id = '${cart}' AND status = 'active'`,
    ],
    { cwd: ROOT }
  )
}

/**
 * No control inside the page's main content stops behind the hold bar, or the header's row under it,
 * when the focus brings it in at the top of the screen: the root's scroll padding keeps their room
 * and 16 px more. The walk goes back up from the page's end, so each control comes in at the top.
 */
async function expectFocusClearOfHoldBar(page: Page) {
  const foot = await headerRow(page).evaluate((row) => row.getBoundingClientRect().bottom)
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
    const end = document.createElement("span")
    end.tabIndex = -1
    document.querySelector("main")!.append(end)
    end.focus({ preventScroll: true })
    end.remove()
  })
  const behind: string[] = []
  let walked = 0
  for (; walked < 80; walked++) {
    await page.keyboard.press("Shift+Tab")
    const focused = await page.evaluate(() => {
      const control = document.activeElement
      if (!(control instanceof HTMLElement) || !control.closest("main")) return null
      const label = control.getAttribute("aria-label") ?? control.innerText
      return { name: label.trim().slice(0, 40), top: control.getBoundingClientRect().top }
    })
    if (!focused) break
    if (focused.top < foot - 0.5) behind.push(focused.name)
  }
  expect(walked).toBeGreaterThan(5)
  expect(behind).toEqual([])
}

test("the hold counts down from Pay: a closed window keeps it, Pay reopens the same attempt, it warns before it ends, and its end is a dialog whose Try paying again starts a new attempt", async ({
  page,
}) => {
  const context = page.context()
  await installCheckoutFakes(context, "dismiss")
  await checkoutFrom(page, HOLD_PIECE)
  await fillAddress(page)
  const main = page.getByRole("main")
  await payButton(page).click()

  await expect(main.getByRole("status").filter({ hasText: CLOSED })).toBeVisible()
  // The bar at the top counts the hold down in tabular figures, the whole of it hidden from a
  // screen reader, which reads the clock time instead.
  const bar = holdBar(page)
  await expect(bar).toHaveText(/^We're holding your pieces for (9:\d\d|10:00) while you pay$/, {
    useInnerText: true,
  })
  await expect(bar).toHaveAttribute("aria-hidden", "true")
  await expect(bar.locator(".tabular-nums")).toHaveCSS("font-variant-numeric", "tabular-nums")
  await expect(bar).toHaveCSS("position", "sticky")
  const sentence = main.getByText(/^We're holding your pieces until \d{1,2}(:\d\d)? (am|pm)\.$/)
  await expect(sentence).toBeAttached()
  const said = await sentence.textContent()
  // Pay names the deadline as its description, so a screen reader hears it at the button.
  await expect(payButton(page)).toHaveAccessibleDescription(said!)
  // It ticks.
  const shown = await holdSecondsShown(page)
  await expect.poll(() => holdSecondsShown(page)).toBeLessThan(shown)
  // Razorpay's window closes itself when the hold does.
  const [first] = await openedCheckouts(page)
  expect(first?.timeout).toBeGreaterThan(590)
  expect(first?.timeout).toBeLessThanOrEqual(600)

  // The one Pay button opens the window again for the same attempt and the same deadline, with no
  // second attempt started.
  await expect(payButton(page)).toBeFocused()
  await payButton(page).click()
  await expect(async () => {
    const opened = await openedCheckouts(page)
    expect(opened).toHaveLength(2)
    expect(opened[1]?.order_id).toBe(opened[0]?.order_id)
  }).toPass()
  await expect(main.getByText(said!)).toBeAttached()

  // The live regions exist before anything is announced, polite and assertive.
  const region = main.locator("[data-hold]")
  const polite = region.locator('[role="status"]')
  const assertive = region.locator('[role="alert"]')
  await expect(polite).toHaveText("")
  await expect(assertive).toHaveText("")
  await expectAccessible(page)

  // The bar is the top of the page, above the header.
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect.poll(async () => (await bar.boundingBox())?.y).toBe(0)
  expect((await headerRow(page).boundingBox())!.y).toBeGreaterThanOrEqual(56)
  // Scrolled at 1,440 px, the bar stays at the top of the screen, 56 px tall, the header's 69 px row
  // stays under it, and the root keeps their room and 16 px more free, so a keyboard walk up the page
  // leaves no control behind them.
  const viewport = page.viewportSize()!
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(() => window.scrollTo(0, 600))
  await expect.poll(async () => (await bar.boundingBox())?.y).toBe(0)
  expect((await bar.boundingBox())!.height).toBe(56)
  expect(await headerRow(page).boundingBox()).toMatchObject({ y: 56, height: 69 })
  expect(await scrollPaddingTop(page)).toBe("141px")
  await expectFocusClearOfHoldBar(page)
  await page.setViewportSize(viewport)

  // Leaving for the bag shows no bar and keeps no room for it at the top of the bag, only the row's. The bar lives
  // in the layout's slot, outside the page it belongs to: Next keeps the checkout hidden, the bar
  // hidden with it, or lets it go.
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Back to bag" })
    .filter({ visible: true })
    .click()
  await expectPageHeading(page, "Your bag")
  await expect(bar).toBeHidden()
  expect(await scrollPaddingTop(page)).toBe("85px")
  await page.goBack()
  await expectPageHeading(page, "Check out")

  // A reload and Pay again: the same attempt, the hold unmoved. The account kept the address, which
  // the checkout now opens with.
  await page.reload()
  await expect(main.getByLabel("Mobile number")).not.toHaveValue("")
  await payButton(page).click()
  await expect(main.getByText(said!)).toBeAttached()

  // On Playwright's clock from here, the page loaded afresh, so every timer the count sets is the
  // clock's. Time runs as usual until the journey moves it on.
  await page.clock.install()
  await page.reload()
  await payButton(page).click()
  await expect(main.getByText(said!)).toBeAttached()

  // The hold warns before it ends: politely at two minutes, assertively at twenty seconds.
  await runHoldTo(page, 100)
  await expect(polite).toHaveText("2 minutes left to pay.")
  await expect(assertive).toHaveText("")
  await runHoldTo(page, 10)
  await expect(assertive).toHaveText("20 seconds left to pay.")

  // Its end: the bar and the sentence go, and the dialog says so, with the focus on Try paying
  // again; a press on the scrim leaves it open.
  await runHoldTo(page, -1)
  const dialog = page.getByRole("alertdialog", { name: "Your 10 minutes are up" })
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAccessibleDescription(
    "We've let your pieces go back to the stall for other shoppers. If you didn't finish paying, nothing was charged."
  )
  await expect(dialog).toContainText(
    /If you paid just as time ran out, you don't need to do anything\. We'll email \S+@artisankatha\.test within a few minutes\./
  )
  await expect(dialog).toContainText(
    "Trying again holds whatever's still available for another 10 minutes. Your bag is as you left it."
  )
  await expect(dialog.getByRole("button", { name: "Try paying again" })).toBeFocused()
  await expect(dialog.getByRole("link", { name: "Back to bag" })).toHaveAttribute("href", "/bag")
  await expect(bar).toHaveCount(0)
  await expect(main.getByText(said!)).toHaveCount(0)
  await page.mouse.click(4, 4)
  await expect(dialog).toBeVisible()
  await expectAccessible(page)

  // Try paying again presses Pay again: the dialog closes, and the backend, whose hold has run out
  // too, answers a new attempt, so the window opens for a new Razorpay order and the bar counts
  // the new hold.
  await runHoldOutOnBackend(context)
  const before = await openedOrders(page)
  await dialog.getByRole("button", { name: "Try paying again" }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => (await openedOrders(page)).length).toBe(before.length + 1)
  expect(before).not.toContain((await openedOrders(page)).at(-1))
  await expect(bar).toHaveText(/^We're holding your pieces for (9:\d\d|10:00) while you pay$/, {
    useInnerText: true,
  })
  await expect(payButton(page)).toBeFocused()

  // Escape does what Back to bag does.
  await runHoldTo(page, -1)
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page).toHaveURL(/\/bag$/)
  await expectPageHeading(page, "Your bag")
  await expect(dialog).toHaveCount(0)
})

test("two shoppers: the holder's hold counts down, the competitor reads Temporarily reserved", async ({
  browser,
  baseURL,
}) => {
  const backend = await newRequest.newContext({ baseURL: BACKEND })
  const stock = await stockOf(await adminApi(backend), CONTESTED.handle)
  // One piece is left, so the holder's hold takes the last of it.
  await stock.leaveOne()
  const holder = await browser.newContext({ baseURL })
  await installCheckoutFakes(holder, "dismiss")
  const competitor = await browser.newContext({ baseURL })
  try {
    const page = await holder.newPage()
    await checkoutFrom(page, CONTESTED_PATH)
    await fillAddress(page)
    await payButton(page).click()
    await expect(holdBar(page)).toBeVisible()
    await expect(
      page.getByRole("main").getByText(/^We're holding your pieces until/)
    ).toBeAttached()

    const other = await competitor.newPage()
    await other.goto(CONTESTED_PATH)
    const stockLine = other.getByRole("main").locator("#stock-line")
    await expect(stockLine).toContainText("Temporarily reserved")
    await expect(stockLine).toContainText("Someone is paying for the last one right now.")
    const add = other.getByRole("main").getByRole("button", { name: "Add to bag", exact: true })
    await expect(add).toHaveAttribute("aria-disabled", "true")
    await expect(add).toHaveAccessibleDescription(/^Temporarily reserved/)
    // The page itself, read again, is how "it comes back here".
    await expect(
      other.getByRole("main").getByRole("link", { name: "Check again" })
    ).toHaveAttribute("href", CONTESTED_PATH)
    await expectAccessible(other)

    // On a phone the buy bar says so, turned off, with the stock line as its reason.
    const phone = await competitor.newPage()
    await phone.setViewportSize({ width: 360, height: 740 })
    await phone.goto(CONTESTED_PATH)
    const bar = phone.getByRole("main").getByRole("button", { name: "Temporarily reserved" })
    await expect(bar).toBeVisible()
    await expect(bar).toHaveAttribute("aria-disabled", "true")
    await expect(bar).toHaveAccessibleDescription(/^Temporarily reserved/)
    await expect(
      phone.getByRole("main").getByRole("button", { name: /^Add to bag, / })
    ).toHaveCount(0)
    // A press submits nothing: the bar keeps the focus and the page stays.
    await bar.focus()
    await phone.keyboard.press("Enter")
    await expect(bar).toBeFocused()
    await expect(phone).toHaveURL(new RegExp(`${CONTESTED_PATH}$`))
    await expectAccessible(phone)
  } finally {
    await holder.close()
    await competitor.close()
    await stock.set(stock.stocked)
    await backend.dispose()
  }
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })

  test("the hold counts down in two lines at the top of the screen, and ends in the dialog, whose actions stack", async ({
    page,
  }) => {
    const context = page.context()
    await installCheckoutFakes(context, "dismiss")
    await page.clock.install()
    await checkoutFrom(page, PHONE_PIECE)
    await fillAddress(page)
    const main = page.getByRole("main")
    await payButton(page).click()
    await expect(main.getByRole("status").filter({ hasText: CLOSED })).toBeVisible()
    await expect(payButton(page)).toBeFocused()

    // The hold bar on a phone: two lines in its 72 px room, sticky at the top of the screen as the
    // page scrolls, with the header's 57 px row under it, which stays on the way down the checkout, and
    // the root keeps their room and 16 px more free. At 390 px the same.
    const hold = holdBar(page)
    await expect(hold).toHaveText(
      /^Holding your pieces for (9:\d\d|10:00)\s+Nobody else can buy them while you pay\.$/,
      { useInnerText: true }
    )
    await page.mouse.wheel(0, 400)
    await expect.poll(async () => (await hold.boundingBox())?.y).toBe(0)
    expect((await hold.boundingBox())!.height).toBe(72)
    expect(await headerRow(page).boundingBox()).toMatchObject({ y: 72, height: 57 })
    expect(await scrollPaddingTop(page)).toBe("145px")
    await expectNoOverflow(page)
    await expectFocusClearOfHoldBar(page)
    const phone = page.viewportSize()!
    await page.setViewportSize({ width: 390, height: 844 })
    await page.mouse.wheel(0, 400)
    await expect.poll(async () => (await hold.boundingBox())?.y).toBe(0)
    expect((await hold.boundingBox())!.height).toBe(72)
    await page.setViewportSize(phone)

    // Its end: the dialog over the page, its actions stacked across it; Try paying again starts a
    // new attempt.
    await runHoldTo(page, -1)
    const dialog = page.getByRole("alertdialog", { name: "Your 10 minutes are up" })
    await expect(dialog).toBeVisible()
    const tryAgain = dialog.getByRole("button", { name: "Try paying again" })
    const backToBag = dialog.getByRole("link", { name: "Back to bag" })
    await expect(tryAgain).toBeFocused()
    const [tryBox, backBox] = [(await tryAgain.boundingBox())!, (await backToBag.boundingBox())!]
    expect(backBox.width).toBe(tryBox.width)
    expect(backBox.y).toBeGreaterThan(tryBox.y)
    await expectAccessible(page)
    await expectNoOverflow(page)
    await runHoldOutOnBackend(context)
    const before = await openedOrders(page)
    await tryAgain.click()
    await expect(dialog).toBeHidden()
    await expect.poll(async () => (await openedOrders(page)).length).toBe(before.length + 1)
    expect(before).not.toContain((await openedOrders(page)).at(-1))
    await expect(hold).toBeVisible()
    await expect(payButton(page)).toBeVisible()
  })
})
