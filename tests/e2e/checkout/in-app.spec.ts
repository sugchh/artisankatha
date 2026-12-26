import { devices, expect, test, type Browser, type Page } from "@playwright/test"

import { expectAccessible, expectNoOverflow, expectPageHeading } from "../browse/checks"
import { STOREFRONT } from "../stack/addresses"
import { GUWAHATI, KOLKATA, shopperOf } from "./shopper"

// Inside Instagram and Facebook the checkout says, above the ways to pay, that paying online may not open
// there (ADR 0212), the store's own cases. A browser is told by its user agent, so each case opens one with
// what an app sent; the ADR names where each stands. in-app-browser.test.ts has more of them. The cases
// place no order, and the pieces that they hold are of a wall piece that no other case reads.

const PIECE = "round-lord-jagannath-wall-art"

const INSTAGRAM_ANDROID =
  "Mozilla/5.0 (Linux; Android 16; SM-S938U Build/BP2A.250605.031.A3; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/142.0.7444.102 Mobile Safari/537.36 Instagram 408.0.0.51.78 Android (36/16; 450dpi; 1080x2340; samsung; SM-S938U; pa3q; qcom; en_US; 832162521; IABMV/1)"
const INSTAGRAM_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/23F84 Instagram 444.0.0.31.65 (iPhone18,3; iOS 26_5_2; en_US; en; scale=3.00; 1206x2622; IABMV/1; 1047335181) NW/7 Safari/604.1"
const FACEBOOK_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-A146U Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/122.0.6261.88 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/453.0.0.40.107;]"
const FACEBOOK_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/23D8133 Safari/604.1 MetaIAB Facebook"
/** Messenger's browser, which sends Facebook's marks and is neither app. */
const MESSENGER_ANDROID =
  "Mozilla/5.0 (Linux; Android 12; moto g 5G (2022) Build/S1SAS32.47-77-9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/111.0.5563.116 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/402.0.0.11.101;]"

const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }

type Shopper = Awaited<ReturnType<typeof shopperOf>>

/** Runs the steps on the bag's checkout in a browser of its own, signed in as the shopper. */
async function atCheckout(
  browser: Browser,
  options: Parameters<Browser["newContext"]>[0],
  shopper: Shopper,
  bag: string,
  steps: (page: Page) => Promise<void>
) {
  const context = await browser.newContext({ baseURL: STOREFRONT, ...options })
  try {
    const page = await context.newPage()
    await shopper.open(page, bag)
    await page.goto("/checkout")
    await expectPageHeading(page, "Check out")
    await page.waitForLoadState("load")
    await steps(page)
  } finally {
    await context.close()
  }
}

const option = (page: Page, name: string) =>
  page.getByRole("main").getByRole("radio", { name, exact: true })

for (const [app, phones] of [
  ["Instagram", { Android: INSTAGRAM_ANDROID, "an iPhone": INSTAGRAM_IPHONE }],
  ["Facebook", { Android: FACEBOOK_ANDROID, "an iPhone": FACEBOOK_IPHONE }],
] as const) {
  test(`inside ${app} the checkout says above the ways to pay that paying online may not open, and names cash where the courier takes it`, async ({
    browser,
    request,
  }) => {
    const shopper = await shopperOf(request, PIECE)
    const { id } = await shopper.bag(1)
    const alone = `Paying online may not open inside ${app}. Open this page in your browser.`
    const withCash = `Paying online may not open inside ${app}. Open this page in your browser, or choose cash on delivery.`

    for (const userAgent of Object.values(phones)) {
      await atCheckout(browser, { ...PHONE, userAgent }, shopper, id, async (page) => {
        const main = page.getByRole("main")
        const line = main.getByText(withCash, { exact: true })
        await expect(line).toBeVisible()
        const online = option(page, "Pay online")
        const [said, way] = await Promise.all([line.boundingBox(), online.boundingBox()])
        expect(said!.y + said!.height).toBeLessThan(way!.y)
        // A shopper who hears the page reads it with the way to pay that it is about.
        await expect(online).toHaveAccessibleDescription(new RegExp(`${withCash}$`))
        await expectNoOverflow(page)
        await expectAccessible(page)

        // Cash waits for the PIN code's answer, and this courier takes none there.
        await main.getByRole("button", { name: /delivery address/i }).click()
        await main.getByLabel("PIN code").fill(GUWAHATI.postal_code)
        await expect(option(page, "Cash on delivery")).toHaveAccessibleDescription(
          /isn't available at this PIN code/
        )
        await expect(main.getByText(alone, { exact: true })).toBeVisible()
        await main.getByLabel("PIN code").fill(KOLKATA.postal_code)
        await expect(line).toBeVisible()
      })
    }
  })
}

/** What the line begins with, whichever app it names. */
const LINE = /may not open inside/

test("no other browser has the line: not a phone's own, not a laptop's, and not Messenger's", async ({
  browser,
  request,
}) => {
  const shopper = await shopperOf(request, PIECE)
  const { id } = await shopper.bag(1)

  for (const options of [
    { ...PHONE, userAgent: devices["Pixel 7"].userAgent },
    { ...PHONE, userAgent: devices["iPhone 15"].userAgent },
    { ...PHONE, userAgent: MESSENGER_ANDROID },
    { viewport: { width: 1280, height: 800 }, userAgent: devices["Desktop Chrome"].userAgent },
    { viewport: { width: 1280, height: 800 }, userAgent: devices["Desktop Safari"].userAgent },
  ]) {
    await atCheckout(browser, options, shopper, id, async (page) => {
      await expect(option(page, "Pay online")).toBeChecked()
      await expect(option(page, "Cash on delivery")).not.toHaveAttribute("aria-disabled", "true")
      await expect(page.getByText(LINE)).toHaveCount(0)
    })
  }
})

test("inside Instagram the line goes while paying online is closed to the shopper", async ({
  browser,
  request,
}) => {
  const shopper = await shopperOf(request, PIECE)
  const { id } = await shopper.bag(1)
  const options = { ...PHONE, userAgent: INSTAGRAM_ANDROID }
  await atCheckout(browser, options, shopper, id, async (page) => {
    await expect(page.getByText(LINE)).toBeVisible()

    // Three payments that nobody made within the hour (ADR 0195).
    for (let hold = 0; hold < 3; hold += 1) await shopper.unpaidHold(15)
    await page.reload()
    await expect(option(page, "Pay online")).toHaveAttribute("aria-disabled", "true")
    await expect(option(page, "Cash on delivery")).toBeChecked()
    await expect(page.getByText(LINE)).toHaveCount(0)
    await expectNoOverflow(page)
  })
})
