import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from "@playwright/test"

import { adminApi, signInToAdmin } from "./admin-api"
import { expectAccessible, expectNoOverflow } from "./browse/checks"
import { installCheckoutFakes } from "./checkout/fakes"
import { shopperOf } from "./checkout/shopper"
import { signInCiShopper } from "./ci-shopper"
import { BACKEND } from "./stack/addresses"

// The pause (ADR 0126): the operator pauses ordering in Admin's Ordering panel with the day it
// reopens, and the store follows at its next request. The pause notice then stands in place of the
// announcement on every page but the checkout, under an Add to bag that still adds, and as the
// reason beside the drawer's, the bag's and the checkout's turned-off button, at 1,280 and 360 px.
// Opened again, the notice goes, Checkout is a link and Pay submits. The old store's pause.spec.ts,
// whose operator types the switch into Admin's metadata editor. Each width is a browser of its own
// with a shopper of its own. A pause changes every page, so this project runs last of all, and it
// opens ordering again whatever happens.

const PIECE = "/products/pink-rim-round-lidded-basket"
const KOLKATA = "700029"
const WIDTHS = [
  { name: "1280", viewport: { width: 1280, height: 800 }, isMobile: false },
  { name: "360", viewport: { width: 360, height: 740 }, isMobile: true },
] as const

test.describe.configure({ mode: "serial" })

const shoppers = new Map<string, BrowserContext>()

/**
 * The day 30 days from today in India, as the form's field takes it, and the notice's words for it.
 */
function reopening() {
  const date = new Date(Date.now() + 30 * 86_400_000)
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date)
  const day = new Date(`${iso}T00:00:00Z`)
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(day)
  // The day and the month are joined by a no-break space, which `\s` matches.
  const words = `${part({ weekday: "long" })}\\s${day.getUTCDate()}\\s${part({ month: "long" })}`
  return { iso, notice: new RegExp(`^Checkout is paused until ${words}\\.$`) }
}

const REOPENS = reopening()

/** Admin's Ordering panel, on a page of its own signed in as the operator. */
async function orderingPanel(page: Page) {
  await signInToAdmin(page)
  await page.goto("/app/settings/store")
  const panel = page.getByRole("region", { name: "Ordering" })
  await expect(panel.getByText(/^(Open|Paused)$/)).toBeVisible()
  return panel
}

/** Reads the home's HTML until the pause shows, or has gone: the storefront has then been told. */
async function waitForPause(request: APIRequestContext, paused: boolean) {
  await expect
    .poll(async () => (await (await request.get("/")).text()).includes("Checkout is paused"), {
      timeout: 30_000,
    })
    .toBe(paused)
}

/** Over the header: the announcement, or the pause notice in its place. */
const announcements = (page: Page) => page.getByRole("region", { name: "Announcements" })

test.beforeAll(async ({ browser }, testInfo) => {
  const { baseURL } = testInfo.project.use
  for (const { name, viewport, isMobile } of WIDTHS) {
    const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch: isMobile })
    await installCheckoutFakes(context, "success")
    // Checking out needs an account (ADR 0092).
    await signInCiShopper(context)
    shoppers.set(name, context)
  }
})

test.afterAll(async ({ playwright }) => {
  const backend = await playwright.request.newContext({ baseURL: BACKEND })
  await (await adminApi(backend)).post("/admin/ordering", { ordering_paused: false })
  await backend.dispose()
  for (const context of shoppers.values()) await context.close()
})

test("the operator pauses ordering with the day it reopens, and is stopped on a day that has passed", async ({
  browser,
}) => {
  // Admin's phone width, as its other journeys have.
  const admin = await browser.newPage({ baseURL: BACKEND, viewport: { width: 390, height: 844 } })
  const panel = await orderingPanel(admin)
  await expect(panel).toContainText("Shoppers can check out and pay.")
  await expect(panel.getByRole("button", { name: "Open ordering" })).toHaveCount(0)

  await panel.getByRole("button", { name: "Pause ordering" }).click()
  const form = admin.getByRole("dialog", { name: "Pause ordering" })
  const day = form.getByLabel("Reopens on (optional)")
  await expect(day).toBeFocused()
  await expect(form.getByRole("status")).toHaveText(
    "Shoppers will read: Checkout is paused for now."
  )
  await day.fill("2026-01-01")
  await form.getByRole("button", { name: "Pause ordering" }).click()
  await expect(day).toBeFocused()
  await expect(day).toHaveAccessibleDescription(
    "That day has passed. Choose a later one, or clear it."
  )
  await day.fill(REOPENS.iso)
  await form.getByRole("button", { name: "Pause ordering" }).click()

  await expect(form).toBeHidden()
  await expect(panel.getByText("Paused", { exact: true })).toBeVisible()
  await expect(panel).toContainText("Nobody can pay. Shoppers read: Checkout is paused until")
  await expect(panel.getByRole("button", { name: "Change the day" })).toBeFocused()
  await admin.close()
})

test("while ordering is paused with a date, every place says so, Add to bag still adds and Checkout, Pay and Place order are disabled with the notice as their reason", async ({
  request,
}) => {
  await waitForPause(request, true)

  for (const { name } of WIDTHS) {
    const page = await shoppers.get(name)!.newPage()
    const main = page.getByRole("main")

    // In place of the announcement, on a browse page.
    await page.goto("/")
    await expect(announcements(page)).toHaveText(REOPENS.notice)
    await expect(announcements(page)).not.toContainText("Free delivery")
    await expectNoOverflow(page)

    // Under Add to bag, which still adds the piece.
    await page.goto(PIECE)
    await expect(announcements(page)).toHaveText(REOPENS.notice)
    const add = main.getByRole("button", { name: "Add to bag", exact: true })
    await expect(add).toBeVisible()
    await expect(add).not.toHaveAttribute("aria-disabled")
    // On a phone the buy bar's button stays on too.
    if (name === "360") {
      const bar = main.getByRole("button", { name: /^Add to bag, ₹/ })
      await expect(bar).toBeVisible()
      await expect(bar).not.toHaveAttribute("aria-disabled")
    }
    await expect(main.getByRole("status").filter({ hasText: /Checkout is paused/ })).toHaveText(
      REOPENS.notice
    )
    await expectAccessible(page)
    await expectNoOverflow(page)
    await add.click()
    const drawer = page.getByRole("dialog", { name: "Added to your bag" })
    await expect(drawer).toContainText("Pink Rim Round Lidded Basket")
    // The drawer's Checkout is off too, with the same reason.
    const drawerCheckOut = drawer.getByRole("button", { name: "Checkout" })
    await expect(drawerCheckOut).toHaveAttribute("aria-disabled", "true")
    await expect(drawerCheckOut).toHaveAccessibleDescription(REOPENS.notice)
    await expect(drawer.getByRole("link", { name: "Checkout" })).toHaveCount(0)
    await expectAccessible(page)
    await drawer.getByRole("button", { name: "Close bag" }).click()
    await expect(drawer).toBeHidden()

    // The bag: the line still changes, and Checkout is off with the notice as its reason, in the
    // summary or, on a phone, in the buy bar.
    await page.goto("/bag")
    await expect(
      main.getByRole("listitem").filter({ hasText: "Pink Rim Round Lidded Basket" })
    ).toBeVisible()
    const checkOut = main.getByRole("button", { name: "Checkout" })
    await expect(checkOut).toHaveAttribute("aria-disabled", "true")
    await expect(checkOut).toHaveAccessibleDescription(REOPENS.notice)
    await expect(main.getByRole("link", { name: "Checkout" })).toHaveCount(0)
    await expectAccessible(page)
    await expectNoOverflow(page)

    // The checkout: no bar over the header, and Pay, then Place order, off with the same reason.
    await page.goto("/checkout")
    await expect(page.getByRole("heading", { level: 1, name: "Check out" })).toBeVisible()
    await expect(announcements(page)).toBeHidden()
    const pay = main.getByRole("button", { name: /^Pay ₹/ })
    await expect(pay).toHaveAttribute("aria-disabled", "true")
    await expect(pay).toHaveAccessibleDescription(REOPENS.notice)
    // It keeps the focus, and a press submits nothing.
    await pay.focus()
    await page.keyboard.press("Enter")
    await expect(pay).toBeFocused()
    // Nor does Enter in a field: the form has no button that submits it.
    await main.getByLabel("Mobile number").press("Enter")
    await expect(page).toHaveURL(/\/checkout$/)
    await expect(main.getByText(/^Fix \d+ things/)).toHaveCount(0)
    await main.getByLabel("PIN code").fill(KOLKATA)
    await expect(main.getByRole("status").filter({ hasText: "and reaches you" })).toBeVisible()
    await main.getByRole("radio", { name: /^Cash on delivery/ }).check()
    const place = main.getByRole("button", { name: "Place order" })
    await expect(place).toHaveAttribute("aria-disabled", "true")
    await expect(place).toHaveAccessibleDescription(REOPENS.notice)
    await expectAccessible(page)
    await expectNoOverflow(page)
    await page.close()
  }
})

test("while ordering is paused, the checkout inside Instagram says nothing of paying online", async ({
  browser,
  request,
}, testInfo) => {
  await waitForPause(request, true)
  const { baseURL } = testInfo.project.use
  const { viewport, isMobile } = WIDTHS[1]
  // What Instagram's own browser sends (ADR 0212).
  const userAgent =
    "Mozilla/5.0 (Linux; Android 16; SM-S938U Build/BP2A.250605.031.A3; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/142.0.7444.102 Mobile Safari/537.36 Instagram 408.0.0.51.78 Android (36/16; 450dpi; 1080x2340; samsung; SM-S938U; pa3q; qcom; en_US; 832162521; IABMV/1)"
  const context = await browser.newContext({ baseURL, viewport, isMobile, userAgent })
  try {
    const shopper = await shopperOf(request, "pink-rim-round-lidded-basket")
    const page = await context.newPage()
    await shopper.open(page, (await shopper.bag(1)).id)
    await page.goto("/checkout")
    const main = page.getByRole("main")
    await expect(main.getByRole("radio", { name: "Pay online", exact: true })).toBeVisible()
    await expect(main.getByText(REOPENS.notice)).toBeVisible()
    await expect(main.getByText(/may not open inside/)).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test("once the operator opens ordering again, the notice is gone, Checkout is a link and Pay a submit button", async ({
  browser,
  request,
}) => {
  const admin = await browser.newPage({ baseURL: BACKEND })
  const panel = await orderingPanel(admin)
  await panel.getByRole("button", { name: "Open ordering" }).click()
  await expect(panel.getByText("Open", { exact: true })).toBeVisible()
  await admin.close()
  await waitForPause(request, false)

  for (const { name } of WIDTHS) {
    const page = await shoppers.get(name)!.newPage()
    const main = page.getByRole("main")

    await page.goto(PIECE)
    await expect(announcements(page)).not.toContainText("Checkout is paused")
    await expect(main.getByRole("button", { name: "Add to bag", exact: true })).toBeVisible()
    await expect(main.getByText(/Checkout is paused/)).toHaveCount(0)

    await page.goto("/bag")
    await expect(main.getByRole("link", { name: "Checkout" })).toHaveAttribute("href", "/checkout")

    await page.goto("/checkout")
    const pay = main.getByRole("button", { name: /^Pay ₹/ })
    await expect(pay).toHaveAttribute("type", "submit")
    await expect(pay).not.toHaveAttribute("aria-disabled")
    await expect(main.getByText(/Checkout is paused/)).toHaveCount(0)
    await page.close()
  }
})
