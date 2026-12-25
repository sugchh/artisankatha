import {
  expect,
  request as newRequest,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test"

import { adminApi, stockOf, type AdminApi } from "../admin-api"
import {
  enlargeText,
  expectAccessible,
  expectNoOverflow,
  expectPageHeading,
  expectTextInsideBoxes,
  waitForStreamedSections,
} from "../browse/checks"
import { addSessionCookie } from "../ci-shopper"
import { orderLinkFor } from "../inbox"
import { BACKEND, COURIER_WEBHOOK_TOKEN, FAKES, STOREFRONT } from "../stack/addresses"
import { placeCodOrder, placePaidOrder, type PlacedOrder } from "../store-api"

// The order link's journey (04 T8.5, E.3, E.4.9; 05 §8.12; ADR-176): the CI
// test customer places a cash-on-delivery order through the store's own
// routes, signed in (TMA.8, ADR-226), and opens the link in the confirmation
// email Mailpit holds, on a device where it is not signed in. The token
// leaves the address bar on the exchange's 303 and lands in the httpOnly
// order cookie, and `/order/view` heads the order with its number, the
// line saying when it was placed, how it is paid, its pieces and its total,
// and the next step, the call to confirm it, with the timeline folded under
// it as "Every step", which the journey opens to read the steps (ADR-322).
// The record under it (ADR-328): the piece's words without its listing's
// "not included" note, Delivery, Payment and Invoice as three cards, the
// invoice not issued yet, the link's note, the help section last, and no
// "Keep browsing the stall".
// The operator's Create shipment packs it, the next step offering "Track
// the parcel", with the invoice's download in its card and the courier's
// tracking page and AWB on the way; the courier's scan, posted as
// Shiprocket posts it, moves it on its way with the last scan shown; and
// the operator's native Mark as delivered moves it to delivered and opens
// the return window, which the next step counts from that day and the page
// says once. Axe at 1280 and 360
// px, nothing overflowing at 360, 768 or 1280 (ADR-137), and the page with
// an order fetches no script file of ours that the page loaded cold does
// not, which the budget check weighs (04 E.8). The order's two pages, the
// confirmation and the link's, its "Every step" open, keep their words
// inside their boxes at enlarged text, placed and again once packed, and
// with three pieces, whose photographs lean beside the confirmation's head
// from 1024 px (ADR-200). A forged link and the page without its cookie
// grant nothing. The journey buys pieces no other journey buys and puts
// their stock back.
//
// Two orders whose parcel the courier couldn't deliver, in cash and paid online, are the store's own
// cases (ADR 0206): each page of theirs says that it comes back, and then that it is back.
//
// The old store's tests/e2e/order/order.spec.ts (ADR 0145), in the checkout project's run. Its
// changes, each where it pinned the old store:
// - Each order is a new shopper's own (store-api.ts), where the old reset its one CI customer
//   before each case, so no case resets one.
// - The confirmation email is read at the fake SES (inbox.ts), where the old read Mailpit, and its
//   link is on the stack's own storefront address.
// - The confirmation is the account's page at /order/confirmed/<order id> (ADR 0101), where the
//   old read it through the order cookie at /order/confirmed/<number>. So the enlarged-text check
//   reads it in a browser of its own signed in as the order's shopper, and the link's browser stays
//   signed out.
// - The courier's webhook carries the token stack/backend.sh sets, from stack/addresses.ts, and the
//   fake Shiprocket is the one at FAKES.
// - Before an invoice exists its card says when it comes (ADR 0140), where the old said "Not issued
//   yet.".
// - Each case has the old config's 120 seconds, where this config gives 60.

const SHIPROCKET_FAKE = `${FAKES}/shiprocket`
const HANDLE = "multicolour-striped-lidded-basket"
// Three pieces inside the cash-on-delivery limit, for an order of several.
const PIECES = [
  "painted-figural-hand-fan-set",
  "blue-cream-round-woven-tray",
  "midnight-botanical-spectacle-case",
] as const
const DAY = /(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d{1,2}\s\w+/
/** The Invoice card's words before the invoice is issued (ADR 0140). */
const NOT_ISSUED = "We'll issue it when we pack your order."

test.describe.configure({ mode: "serial", timeout: 120_000 })

let backend: APIRequestContext
let api: AdminApi
let stocks: Awaited<ReturnType<typeof stockOf>>[]

test.beforeAll(async () => {
  backend = await newRequest.newContext({ baseURL: BACKEND })
  api = await adminApi(backend)
  stocks = await Promise.all([HANDLE, ...PIECES].map((handle) => stockOf(api, handle)))
})

test.afterAll(async () => {
  for (const stock of stocks) await stock.set(stock.stocked)
  await backend.dispose()
})

/** The next step (05 §8.12, ADR-322): the card named by its title. */
const nextStep = (page: Page, title: string | RegExp) =>
  page.getByRole("main").getByRole("region", { name: title })

/** One of the record's three cards (05 §8.12, ADR-328), named by its heading. */
const recordCard = (page: Page, name: "Delivery" | "Payment" | "Invoice") =>
  page.getByRole("main").getByRole("region", { name })

/** A delivered order's next step, titled with its day. */
const DELIVERED = /^Delivered \d{1,2}\s\w+$/

/** Opens the timeline folded under the next step (05 §7.28, ADR-322). */
async function openEveryStep(page: Page) {
  await page.getByRole("main").locator("summary", { hasText: "Every step" }).click()
  await expect(
    page.getByRole("main").getByRole("list", { name: "Your order's progress" })
  ).toBeVisible()
}

/** The timeline's current step (05 §7.28), once "Every step" is open. */
const currentStep = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("list", { name: "Your order's progress" })
    .locator('li[aria-current="step"]')

/**
 * A page in a browser of its own, signed in as the order's shopper, for the confirmation, which is
 * the account's page (ADR 0101), and the way to close it.
 */
async function accountPage(browser: Browser, order: PlacedOrder) {
  const context = await browser.newContext({ baseURL: STOREFRONT })
  await addSessionCookie(context, order.token)
  return { page: await context.newPage(), close: () => context.close() }
}

// Enlarged text (WCAG 2.2 1.4.4; #305, ADR-200): the confirmation and the
// order link's page, both read through the order cookie, have no overflow
// and keep every line of text inside its box at the default size and at 150
// and 200 %, at 360, 390, 768 and 1024 px; at 360 px and the default size
// axe passes on both (04 I, #54). At 768 px the timeline's steps
// share one row at the default size, and at 200 % the last goes under the
// first, the steps that cannot have a column in the first row going under
// the others; on the order link's page the record's three cards share a row
// at the default size and stand one under another at 200 %, and at the
// default size each line's photograph is pinned to the top beside its title
// (ADR-328).
async function expectOrderPagesFitEnlarged(link: Page, browser: Browser, order: PlacedOrder) {
  const account = await accountPage(browser, order)
  const pages = [
    { page: account.page, path: `/order/confirmed/${order.id}` },
    { page: link, path: "/order/view" },
  ]
  try {
    for (const width of [360, 390, 768, 1024]) {
      for (const { page, path } of pages) {
        const steps = page
          .getByRole("main")
          .getByRole("list", { name: "Your order's progress" })
          .getByRole("listitem")
        const cards = (["Delivery", "Payment", "Invoice"] as const).map((name) =>
          recordCard(page, name)
        )
        const lines = page.getByRole("main").locator(`#what-you-ordered li`)
        await page.setViewportSize({ width, height: 800 })
        await page.goto(path)
        await waitForStreamedSections(page)
        await expectPageHeading(page, `Order AK-${order.display_id}`)
        // The order link's page folds its timeline: open, its steps are measured too.
        if (path === "/order/view") await openEveryStep(page)
        for (const percent of [100, 150, 200]) {
          await test.step(`${path} at ${width} px and ${percent} %`, async () => {
            await enlargeText(page, percent)
            await expectNoOverflow(page)
            await expectTextInsideBoxes(page)
            // axe at 360 px, the checklist's phone width, on the confirmation
            // as on the order view (04 I).
            if (width === 360 && percent === 100) await expectAccessible(page)
            if (path === "/order/view" && percent === 100) {
              for (const line of await lines.all()) {
                const photo = (await line.locator("span").first().boundingBox())!
                const title = (await line.locator("p").first().boundingBox())!
                expect(title.x).toBeGreaterThanOrEqual(photo.x + photo.width)
                expect(Math.abs(title.y - photo.y)).toBeLessThan(8)
              }
            }
            if (width !== 768 || percent === 150) return
            if (path === "/order/view") {
              const [delivery, payment, invoice] = await Promise.all(
                cards.map(async (card) => (await card.boundingBox())!)
              )
              if (percent === 100) {
                expect(payment!.y).toBeCloseTo(delivery!.y, 0)
                expect(invoice!.y).toBeCloseTo(delivery!.y, 0)
              } else {
                expect(payment!.y).toBeGreaterThan(delivery!.y + delivery!.height)
                expect(invoice!.y).toBeGreaterThan(payment!.y + payment!.height)
              }
            }
            const first = (await steps.first().boundingBox())!
            const last = (await steps.last().boundingBox())!
            if (percent === 100) expect(last.y).toBeCloseTo(first.y, 0)
            else expect(last.y).toBeGreaterThan(first.y + first.height)
          })
        }
      }
    }
  } finally {
    await account.close()
  }
  // The journey goes on at its own width and the default text size.
  await link.setViewportSize({ width: 1280, height: 800 })
  await link.reload()
}

/** The courier scans the parcel at the stack's Shiprocket fake, and its webhook for the scan reaches the backend as Shiprocket posts it. */
async function courierScan(awb: string, label: string) {
  const scan = await fetch(`${SHIPROCKET_FAKE}/_fake/shipments/${awb}/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: label }),
  })
  expect(scan.ok).toBe(true)
  const event = await backend.post("/webhooks/courier-events", {
    headers: { "x-api-key": COURIER_WEBHOOK_TOKEN },
    data: await scan.json(),
  })
  expect(event.status()).toBe(200)
}

test("opens the order from the emailed link, the token gone from the address bar, and follows it from placed to delivered", async ({
  page,
  browser,
  baseURL,
}) => {
  const order = await placeCodOrder(api, backend, HANDLE)
  // The stack's `medusa db:migrate` ran the script that starts the count at 1001 (ADR 0163).
  expect(order.display_id).toBeGreaterThanOrEqual(1001)
  const link = await orderLinkFor(order.email, order.display_id)
  const main = page.getByRole("main")

  await test.step("exchanges the token for the order cookie and heads the order", async () => {
    await page.goto(link)
    await expect(page).toHaveURL("/order/view")
    const cookie = (await page.context().cookies()).find(
      (candidate) => candidate.name === "ak_order"
    )
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" })
    await expectPageHeading(page, `Order AK-${order.display_id}`)
    await expect(main.locator("[data-order-status]")).toHaveCount(0)
    await expect(
      main.getByText(/^Placed \w+day \d{1,2}\s\w+, cash on delivery\. 1 piece, ₹[\d,.]+\.$/)
    ).toBeVisible()
    const call = nextStep(page, "We'll call to confirm")
    await expect(
      call.getByText(
        /^We'll call or WhatsApp \+91 [\d ]+ before we pack\. It reaches you .+\. Pay ₹[\d,.]+ in cash at the door\.$/
      )
    ).toBeVisible()
    await expect(call.getByRole("link")).toHaveCount(0)
    // The timeline is folded under the next step until the shopper opens it.
    await expect(main.getByRole("list", { name: "Your order's progress" })).toBeHidden()
    await openEveryStep(page)
    await expect(currentStep(page)).toContainText("Confirmed with you")
    await expect(main.getByText("You can cancel until your order is packed.")).toBeVisible()
    // The record (ADR-328): the piece as ordered, without its listing's note
    // of the cloth in its photograph, then the three cards.
    await expect(main.getByRole("heading", { name: "What you ordered" })).toBeVisible()
    await expect(main.getByText("1 piece. One basket with lid.", { exact: true })).toBeVisible()
    await expect(main).not.toContainText("not included")
    await expect(
      recordCard(page, "Delivery").getByText("12 Lake Road", { exact: true })
    ).toBeVisible()
    await expect(recordCard(page, "Payment")).toContainText(/Pay on delivery\s*₹[\d,.]+/)
    await expect(recordCard(page, "Invoice").getByText(NOT_ISSUED)).toBeVisible()
    await expect(recordCard(page, "Invoice").getByRole("link")).toHaveCount(0)
    await expect(main.getByText("This link works for 7 days from your latest email")).toBeVisible()
    await expect(main).not.toContainText("No account needed")
    // The page has one way forward, the next step's (ADR-328).
    await expect(main.getByRole("link", { name: "Keep browsing the stall" })).toHaveCount(0)
    await expectAccessible(page)
    await expectNoOverflow(page)
  })

  await test.step("keeps both pages' words inside their boxes at enlarged text, placed", async () => {
    await expectOrderPagesFitEnlarged(page, browser, order)
  })

  let awb = ""
  let fulfillmentId = ""
  await test.step("is packed by the operator's Create shipment, with the invoice to download and the parcel's way", async () => {
    const { parcel } = (await api.get(`/admin/orders/${order.id}/shipments`)) as {
      parcel: Record<string, number>
    }
    const shipped = (await api.post(`/admin/orders/${order.id}/shipments`, {
      parcel,
      cod_confirmed: true,
    })) as { fulfilment: { awb: string } }
    awb = shipped.fulfilment.awb
    const { order: fulfilled } = (await api.get(
      `/admin/orders/${order.id}?fields=fulfillments.id`
    )) as { order: { fulfillments: { id: string }[] } }
    fulfillmentId = fulfilled.fulfillments[0]!.id

    await page.reload()
    const track = nextStep(page, "Packed").getByRole("link", { name: /^Track the parcel/ })
    await expect(track).toHaveAttribute("href", `https://shiprocket.co/tracking/${awb}`)
    await expect(track).toHaveAttribute("target", "_blank")
    await openEveryStep(page)
    await expect(currentStep(page)).toContainText("On its way")
    await expect(main.getByText(`AWB ${awb}`)).toBeVisible()
    await expect(main.getByText("It's packed, so you can't cancel it now.")).toBeVisible()
    // The Invoice card: the invoice's number and day, and its download.
    const invoiceCard = recordCard(page, "Invoice")
    await expect(invoiceCard.getByText(/^AK\/\d{2}-\d{2}\/\d{6}, issued on .+\.$/)).toBeVisible()
    await expect(invoiceCard).not.toContainText(NOT_ISSUED)
    const download = invoiceCard.getByRole("link", { name: "Download invoice" })
    await expect(download).toHaveAttribute("href", "/order/view/invoice")
    // The page's own request context carries the order cookie, as a tap would.
    const invoice = await page.request.get("/order/view/invoice")
    expect(invoice.status()).toBe(200)
    expect(invoice.headers()["content-type"]).toBe("application/pdf")
    expect(invoice.headers()["content-disposition"]).toMatch(/^attachment; filename="AK-.*\.pdf"$/)
  })

  // Packed, the pages carry the parcel's way with its AWB, the invoice and
  // the call recorded.
  await test.step("keeps both pages' words inside their boxes at enlarged text, packed", async () => {
    await expectOrderPagesFitEnlarged(page, browser, order)
  })

  await test.step("is on its way after the courier's scan, with the last scan shown", async () => {
    await courierScan(awb, "PICKED UP")
    await page.reload()
    const onItsWay = nextStep(page, "On its way")
    await expect(
      onItsWay.getByText(/^Reaching you .+\. Pay ₹[\d,.]+ in cash at the door\.$/)
    ).toBeVisible()
    await expect(onItsWay.getByRole("link", { name: /^Track the parcel/ })).toHaveAttribute(
      "href",
      `https://shiprocket.co/tracking/${awb}`
    )
    await openEveryStep(page)
    await expect(currentStep(page)).toContainText("At your door")
    await expect(main.getByText(/^Picked up, /)).toHaveText(DAY)
    await expect(
      main.getByText("It's packed and on its way, so you can't cancel it now.")
    ).toBeVisible()
  })

  await test.step("is delivered on the operator's native Mark as delivered, and the return window opens", async () => {
    await api.post(`/admin/orders/${order.id}/fulfillments/${fulfillmentId}/mark-as-delivered`, {})
    await page.reload()
    const delivered = nextStep(page, DELIVERED)
    const returnWindow = /^You can ask to return a piece until .* and we'll pick it up free\.$/
    await expect(delivered.getByText(returnWindow)).toBeVisible()
    // The next step says it, so the help section leaves it out (ADR-328).
    await expect(main.getByText(returnWindow)).toHaveCount(1)
    await expect(recordCard(page, "Payment")).toContainText(/Paid in cash\s*₹[\d,.]+/)
    await expect(delivered.getByRole("link")).toHaveCount(0)
    await expect(delivered).not.toContainText("in cash")
    await openEveryStep(page)
    await expect(currentStep(page)).toHaveCount(0)
    await expect(main.getByRole("link", { name: "WhatsApp us" })).toHaveAttribute(
      "href",
      new RegExp(`\\?text=Order%20AK-${order.display_id}%3A%20$`)
    )
    await expectAccessible(page)
    await expectNoOverflow(page)
  })

  await test.step("fits a tablet and a phone, and fetches no script its cold load does not", async () => {
    for (const width of [768, 360]) {
      await page.setViewportSize({ width, height: 800 })
      await page.reload()
      await expect(nextStep(page, DELIVERED)).toBeVisible()
      await expectNoOverflow(page)
    }
    await expectAccessible(page)
    await page.waitForLoadState("load")
    const cold = await browser.newContext({ baseURL })
    try {
      const visitor = await cold.newPage()
      await visitor.goto("/order/view")
      await expect(
        visitor.getByRole("main").getByText("This link has run out", { exact: false })
      ).toBeVisible()
      // The scripts each page's own HTML names, its tags and its flight data: Next.js 16 also
      // prefetches parts of the pages a page links to, the home page's with its scripts, and
      // those are the linked page's, not this page's (ADR 0145).
      const scriptsOf = async (context: BrowserContext) =>
        new Set(
          (await (await context.request.get("/order/view")).text()).match(
            /static\/chunks\/[\w.-]+\.js/g
          ) ?? []
        )
      const coldScripts = await scriptsOf(cold)
      const own = [...(await scriptsOf(page.context()))]
      expect(own.length).toBeGreaterThan(5)
      expect(own.filter((script) => !coldScripts.has(script))).toEqual([])
    } finally {
      await cold.close()
    }
  })
})

// The store's own case (ADR 0206), in the owner's words: the courier couldn't deliver the parcel.
for (const { way, place, piece, before, after } of [
  {
    ...{ way: "a cash order", place: placeCodOrder, piece: PIECES[0] },
    before: /^The courier couldn't deliver your parcel\. You have nothing to pay\.$/,
    after: null,
  },
  {
    ...{ way: "an order paid online", place: placePaidOrder, piece: PIECES[1] },
    before:
      /^The courier couldn't deliver your parcel\. We'll refund ₹[\d,.]+ to the account you paid from\.$/,
    after:
      /^The courier couldn't deliver your parcel\. We've started a refund of ₹[\d,.]+ back to the account you paid from\. It should reach you within 5 to 7 working days\.$/,
  },
]) {
  test(`says of ${way} that its parcel comes back, and then that it is back, on each of its pages`, async ({
    page,
    browser,
  }) => {
    const order = await place(api, backend, piece)
    const path = `/admin/orders/${order.id}/shipments`
    const { parcel } = (await api.get(path)) as { parcel: Record<string, number> }
    const { fulfilment } = (await api.post(path, { parcel, cod_confirmed: true })) as {
      fulfilment: { awb: string }
    }
    await page.goto(await orderLinkFor(order.email, order.display_id))
    await expect(nextStep(page, "Packed")).toBeVisible()
    const account = await accountPage(browser, order)

    /** What each of the order's pages says of the parcel, and what none of them says. */
    const says = async (words: string, body: RegExp) => {
      await page.reload()
      await expect(nextStep(page, words).getByText(body)).toBeVisible()
      await expect(nextStep(page, words).getByRole("link")).toHaveCount(0)
      await expect(recordCard(page, "Payment")).toContainText(/Total, cancelled\s*₹[\d,.]+/)
      await account.page.goto("/account")
      const listed = account.page.getByRole("main")
      await expect(listed.getByText(`${words}.`, { exact: true })).toBeVisible()
      await account.page.goto(`/order/confirmed/${order.id}`)
      const confirmed = account.page.getByRole("main")
      await expect(
        confirmed.getByText(`${words}. The courier couldn't deliver your parcel.`, { exact: true })
      ).toBeVisible()
      for (const main of [page.getByRole("main"), confirmed]) {
        await expect(main).not.toContainText(
          /AWB|RTO|Track the parcel|Every step|reaching you|at the door|ready for the courier|Order placed/i
        )
      }
    }

    try {
      await courierScan(fulfilment.awb, "PICKED UP")
      await courierScan(fulfilment.awb, "RTO INITIATED")
      await says("Coming back to us", before)
      await expectAccessible(page)
      await courierScan(fulfilment.awb, "RTO DELIVERED")
      await says("Came back to us", before)

      if (after) {
        const fields = "payment_collections.payments.id,payment_collections.payments.amount"
        const { order: paid } = (await api.get(`/admin/orders/${order.id}?fields=${fields}`)) as {
          order: { payment_collections: { payments: { id: string; amount: number }[] }[] }
        }
        const { id, amount } = paid.payment_collections[0]!.payments[0]!
        await api.post(`/admin/payments/${id}/refund`, { amount })
        await says("Came back to us", after)
        await expect(recordCard(page, "Payment")).toContainText(/Refund started \d{1,2}\s\w+/)
      }
      await page.setViewportSize({ width: 360, height: 800 })
      await expectNoOverflow(page)
      await expectAccessible(page)
    } finally {
      await account.close()
    }
  })
}

test("keeps a three-piece order's pages inside their boxes at enlarged text", async ({
  page,
  browser,
}) => {
  const order = await placeCodOrder(api, backend, ...PIECES)
  await page.goto(await orderLinkFor(order.email, order.display_id))
  await expect(page).toHaveURL("/order/view")
  await expect(page.getByRole("main").getByRole("link", { name: /^Midnight/ })).toBeVisible()
  await expectOrderPagesFitEnlarged(page, browser, order)
})

test("grants nothing to a forged link, nor to the page without its cookie", async ({ page }) => {
  const order = await placeCodOrder(api, backend, HANDLE)
  const link = await orderLinkFor(order.email, order.display_id)
  const [body] = link.split("/order/")[1]!.split(".")
  await page.goto(`/order/${body}.forgedsignature`)
  await expect(page).toHaveURL("/order/view")
  const main = page.getByRole("main")
  await expectPageHeading(page, "Your order")
  await expect(main.getByText("This link has run out", { exact: false })).toBeVisible()
  await expect(main.getByText(String(order.display_id))).toHaveCount(0)
  await expect(main.getByRole("link", { name: "Help and contact" })).toHaveAttribute(
    "href",
    "/help"
  )
  // The download without the cookie goes to the page too, never to a file.
  const invoice = await page.request.get("/order/view/invoice", { maxRedirects: 0 })
  expect(invoice.status()).toBe(303)
  expect(invoice.headers()["location"]).toBe("/order/view")
  await expectAccessible(page)
})
