import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test"

import { adminApi, stockOf } from "../admin-api"
import { expectPageHeading, headerRow } from "../browse/checks"
import { BACKEND } from "../stack/addresses"
import { CHECKOUT_SCRIPT, installCheckoutFakes } from "./fakes"
import { payButton } from "./journey"
import { GUWAHATI, KOLKATA, shopperOf } from "./shopper"

// What a press of Pay or Place order comes to stands under the button, and comes into view as it appears
// (ADR 0204), the store's own cases. On a phone the button can be at the foot of the screen, so each case
// puts it there, presses it, and holds the whole answer to be on the screen. The cases buy a tray that no
// other case reads, and give it stock enough through Admin.

const PIECE = "yellow-green-round-woven-tray"

/** A new shopper of this file's, whose bags hold its piece. */
const newShopper = (request: APIRequestContext) => shopperOf(request, PIECE)

test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: BACKEND })
  await (await stockOf(await adminApi(request), PIECE)).set(60)
  await request.dispose()
})

test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })

const placeOrder = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: "Place order" })
const cash = (page: Page) =>
  page.getByRole("main").getByRole("radio", { name: "Cash on delivery", exact: true })

/** What stands under the button: the one region with these words. */
const answer = (page: Page, words: string | RegExp) =>
  page.getByRole("main").getByRole("status").filter({ hasText: words })

/** Opens the checkout, whose page only the store moves: the browser keeps nothing in its place by itself. */
async function openCheckout(page: Page) {
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await page.waitForLoadState("load")
  await page.evaluate(() => {
    document.documentElement.style.overflowAnchor = "none"
  })
}

/**
 * Scrolls until the button stands at the foot of the screen, with all that is under it out of view. It is
 * where the browser itself leaves a control, so the press moves nothing more.
 */
async function putAtFoot(button: Locator) {
  const moved = () =>
    button.evaluate((element) => {
      const before = window.scrollY
      element.scrollIntoView({ block: "end" })
      return Math.abs(window.scrollY - before)
    })
  await expect.poll(moved).toBe(0)
}

async function pressAtFoot(button: Locator) {
  await putAtFoot(button)
  await button.click()
}

/** The whole of it is on the screen, under the header's row, which stays at the top. */
async function expectWhollyInView(page: Page, words: Locator) {
  await expect(words).toBeVisible()
  const outOfView = async () => {
    const row = (await headerRow(page).boundingBox())!
    const box = (await words.boundingBox())!
    const above = Math.max(0, row.y + row.height - box.y)
    return above + Math.max(0, box.y + box.height - page.viewportSize()!.height)
  }
  await expect.poll(outOfView).toBe(0)
}

/** Notes each place that the page stands at from now on, by the frame. Answers how to read them. */
async function notePlaces(page: Page) {
  await page.evaluate(() => {
    const places = ((window as Window & { __places?: number[] }).__places = [window.scrollY])
    const look = () => {
      if (places.at(-1) !== window.scrollY) places.push(window.scrollY)
      requestAnimationFrame(look)
    }
    look()
  })
  return () =>
    page.evaluate(async () => {
      // A page that has just begun to move is somewhere else a few frames on.
      for (let frame = 0; frame < 5; frame += 1) await new Promise(requestAnimationFrame)
      return (window as Window & { __places?: number[] }).__places
    })
}

/** The answer didn't take the focus. */
const expectFocusOutside = (words: Locator) => expect(words.locator(":focus")).toHaveCount(0)

const ANOTHER_OPEN = /^You have another payment open\. Finish it, or try again after /

test("a refused Pay and a refused Place order say why in view, at each press, and the focus stays", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  await shopper.openPayment(await shopper.bag(1))
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)

  const words = answer(page, ANOTHER_OPEN)
  for (const button of [payButton(page), placeOrder(page)]) {
    if (!(await button.isVisible())) await cash(page).check()
    // The second press reads the same words again, which are out of view by then.
    for (const _press of [1, 2]) {
      await pressAtFoot(button)
      await expectWhollyInView(page, words)
      await expectFocusOutside(words)
    }
  }

  await page.setViewportSize({ width: 1280, height: 800 })
  await pressAtFoot(placeOrder(page))
  await expectWhollyInView(page, words)
})

test("a refusal that has cash on delivery chosen in the page's place is in view under Place order", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  for (let hold = 0; hold < 2; hold += 1) await shopper.unpaidHold(15)
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)
  // The hour's third, on the shopper's other phone.
  await shopper.unpaidHold(15)

  await pressAtFoot(payButton(page))
  // The page drawn again is longer over the button: why paying online is closed, and the security check.
  await expect(cash(page)).toBeChecked()
  await expect(answer(page, /^Security check complete$/)).toBeVisible()
  await expectWhollyInView(page, answer(page, /or choose cash on delivery now\.$/))
})

test("a refusal that opens the folded address is in view under Pay", async ({ page }) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  const deleteAddress = await shopper.saveAddress()
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)
  const pinCode = page.getByRole("main").getByLabel("PIN code")
  await expect(pinCode).toBeHidden()
  // On the Addresses page, in another tab.
  await deleteAddress()

  await pressAtFoot(payButton(page))
  await expect(pinCode).toBeVisible()
  await expectWhollyInView(page, answer(page, /^That address is no longer in your account\./))
})

test("the payment window's words are in view as each comes, and closing it puts the focus on Pay", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "hold")
  // Razorpay's script comes once the case lets it.
  let letCome = () => {}
  const mayCome = new Promise<void>((come) => (letCome = come))
  await page.context().route(CHECKOUT_SCRIPT, async (route) => {
    await mayCome
    await route.fallback()
  })
  const shopper = await newShopper(page.request)
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)

  await pressAtFoot(payButton(page))
  // Pay has its answer, and the script is still on its way.
  await expect(page.locator("[data-hold-bar]")).toBeVisible()
  await expectWhollyInView(page, answer(page, /^Opening the payment window\.$/))
  letCome()
  const inWindow = answer(page, /^Pay in the window over this page\./)
  await expectWhollyInView(page, inWindow)
  await expectFocusOutside(inWindow)

  await page.evaluate(() => {
    ;(window as Window & { __razorpayScenario?: string }).__razorpayScenario = "dismiss"
  })
  await pressAtFoot(payButton(page))
  await expectWhollyInView(page, answer(page, /^You closed the payment window/))
  await expect(payButton(page)).toBeFocused()
})

test("a press that gets no answer says so in view, with the focus on the words", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)
  await page.route("**/checkout", (route) => route.abort())

  await pressAtFoot(payButton(page))
  const words = answer(page, /^We didn't hear back from the stall/)
  await expectWhollyInView(page, words)
  await expect(words.locator(":focus")).toHaveCount(1)
})

test("a press that leaves no way to pay has the reasons in view in the button's place, with the focus on them", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  for (let order = 0; order < 3; order += 1) await shopper.cashOrder()
  for (let hold = 0; hold < 2; hold += 1) await shopper.unpaidHold(15)
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)
  // The hour's third, on the shopper's other phone.
  await shopper.unpaidHold(15)

  await pressAtFoot(payButton(page))
  const reasons = page
    .getByRole("main")
    .getByText(/^We can hold pieces for you 3 times an hour while you pay\. .+ Up to 3 cash on/)
  await expect(reasons).toBeFocused()
  await expectWhollyInView(page, reasons)
})

test("an answer comes into view in one step for a shopper who asks for less motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  await shopper.openPayment(await shopper.bag(1))
  await shopper.open(page, (await shopper.bag(1)).id)
  await openCheckout(page)
  await cash(page).check()
  await expect(answer(page, /^Security check complete$/)).toBeVisible()
  await putAtFoot(placeOrder(page))

  const places = await notePlaces(page)
  await placeOrder(page).click()
  await expectWhollyInView(page, answer(page, ANOTHER_OPEN))
  // Where it stood, and where the answer is in view.
  expect(await places()).toHaveLength(2)
})

test("a PIN code that closes the last way to pay after a refused press, and one that opens it again, leave the page and the focus where the shopper has them", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  const shopper = await newShopper(page.request)
  // Paying online is closed for the hour, so without cash on delivery there is no button.
  for (let hold = 0; hold < 3; hold += 1) await shopper.unpaidHold(15)
  const bag = await shopper.bag(1)
  await shopper.open(page, bag.id)
  await openCheckout(page)
  const main = page.getByRole("main")
  await expect(cash(page)).toBeChecked()
  // A second piece, on the shopper's other phone.
  await shopper.addTo(bag.id)
  await placeOrder(page).click()
  const words = answer(page, /^Your total is now ₹1,199\./)
  await expectWhollyInView(page, words)

  await main.getByRole("button", { name: "Change delivery address" }).click()
  const pinCode = main.getByLabel("PIN code")
  await pinCode.focus()
  const places = await notePlaces(page)
  await pinCode.fill(GUWAHATI.postal_code)
  await expect(main.getByText(/Cash on delivery isn't available at this PIN code\.$/)).toBeVisible()
  await expect(placeOrder(page)).toHaveCount(0)
  expect(await places()).toHaveLength(1)
  await expect(pinCode).toBeFocused()
  // The refusal stands under the button again.
  await pinCode.fill(KOLKATA.postal_code)
  await expect(words).toBeVisible()
  expect(await places()).toHaveLength(1)
  await expect(pinCode).toBeFocused()
})
