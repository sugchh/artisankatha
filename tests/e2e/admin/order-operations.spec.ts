import {
  expect,
  request as newRequest,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test"

import { adminApi, signInToAdmin, stockOf, type AdminApi } from "../admin-api"
import { BACKEND, FAKES } from "../stack/addresses"
import { placeCodOrder, placePaidOrder } from "../store-api"

// The old store's Admin journeys on an order's Order operations (ADR 0141), at 390 px, Admin's
// width, against the stack and its fake Shiprocket. A new shopper places a cash-on-delivery order
// for a seeded spectacle case through the store's own routes, as the storefront's server calls
// them (store-api.ts); the operator opens it in Admin, finds the Order operations widget, is asked
// for "Confirmed by phone", ticks it and presses Create shipment with no connection: the press
// fails at once with the offline message, and nothing reaches the backend or the fake Shiprocket,
// then or once the connection is back (ADR 0113). Pressed again online, Cancel stays enabled while
// the press waits, then the invoice is issued and the courier booked, and the widget shows the
// label, the AWB and the invoice download. Medusa's own Cancel on the fulfilment, Mark as delivered
// and Cancel order are each read in the widget without a reload. The Packer's journey waits for
// Admin's roles (76). The journeys put the piece's stock back, so the store the later tiers
// measure is the seeded one.

const HANDLE = "green-white-spectacle-case"
const SHIPROCKET_FAKE = `${FAKES}/shiprocket`
const OFFLINE = "You're offline, so nothing was sent. Try again once you're back online."

/** The orders the Shiprocket fake was sent under our order id, AK-<display id>, as its order search answers them. */
async function shiprocketOrders(displayId: number): Promise<unknown[]> {
  const login = await fetch(`${SHIPROCKET_FAKE}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "e2e@artisankatha.test", password: "fake" }),
  })
  const { token } = (await login.json()) as { token: string }
  const search = await fetch(`${SHIPROCKET_FAKE}/orders?search=AK-${displayId}`, {
    headers: { authorization: `Bearer ${token}` },
  })
  expect(search.ok).toBe(true)
  return ((await search.json()) as { data: unknown[] }).data
}

let backend: APIRequestContext
let api: AdminApi
let stock: Awaited<ReturnType<typeof stockOf>>

test.beforeAll(async () => {
  backend = await newRequest.newContext({ baseURL: BACKEND })
  api = await adminApi(backend)
  stock = await stockOf(api, HANDLE)
})

test.afterAll(async () => {
  await stock.set(stock.stocked)
  await backend.dispose()
})

test("the operator confirms a cash-on-delivery order by phone and creates its shipment from Order operations", async ({
  page,
}) => {
  const order = await placeCodOrder(api, backend, HANDLE)
  const widget = page.getByRole("region", { name: "Order operations" })
  // A row of the widget's list, by its term.
  const row = (label: string) =>
    widget.locator("dl > div").filter({ has: page.locator("dt").getByText(label, { exact: true }) })

  await test.step("signs in at 390 px and finds the widget on the order, waiting for its shipment", async () => {
    await signInToAdmin(page)
    await page.goto(`/app/orders/${order.id}`)
    await expect(widget).toBeVisible()
    await expect(row("Payment").locator("dd")).toHaveText("Cash on delivery")
    await expect(row("Confirmed by phone").locator("dd")).toHaveText("Not yet")
    await expect(widget.getByRole("button", { name: "Create shipment" })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  // The dialog is named by its title, and the order's number describes it, as in Medusa's own
  // create modals.
  const dialog = page.getByRole("dialog", { name: "Create shipment", exact: true })

  await test.step("is asked for Confirmed by phone before anything is booked", async () => {
    await widget.getByRole("button", { name: "Create shipment" }).click()
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAccessibleDescription(`Order #${order.display_id}`)
    // The parcel is summed from the piece's measures.
    for (const field of ["Weight (g)", "Length (cm)", "Width (cm)", "Height (cm)"]) {
      await expect(dialog.getByLabel(field, { exact: true })).not.toHaveValue("")
    }
    await dialog.getByRole("button", { name: "Create shipment" }).click()
    await expect(
      dialog.getByText("Confirm the order with the buyer by phone, then tick Confirmed by phone")
    ).toBeVisible()
  })

  // Every press of Create shipment the page sends, offline or not.
  const shipmentPath = `/admin/orders/${order.id}/shipments`
  const presses: string[] = []
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === shipmentPath) {
      presses.push(request.url())
    }
  })

  await test.step("ticks it and presses Create shipment offline: it fails at once and is never sent", async () => {
    await dialog.getByRole("checkbox", { name: "Confirmed by phone" }).check()
    await page.context().setOffline(true)
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false)
    await dialog.getByRole("button", { name: "Create shipment" }).click()
    await expect(page.getByText(OFFLINE, { exact: true }).first()).toBeVisible()
    await expect(dialog).toBeHidden()
    expect(presses).toEqual([])
    expect(await shiprocketOrders(order.display_id)).toEqual([])

    // React Query sent a paused press as soon as the connection came back;
    // a few seconds online show nothing goes.
    await page.context().setOffline(false)
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true)
    await page.waitForTimeout(3_000)
    expect(presses).toEqual([])
    expect(await shiprocketOrders(order.display_id)).toEqual([])
    await expect(row("Shiprocket order")).toHaveCount(0)
    await expect(widget.getByRole("button", { name: "Create shipment" })).toBeVisible()
  })

  await test.step("presses it online, with Cancel enabled while it waits, and creates the shipment: the invoice, the AWB and the label", async () => {
    // The press waits until the journey lets it through.
    let letThrough = () => {}
    const held = new Promise<void>((resolve) => (letThrough = resolve))
    await page.route(`**${shipmentPath}`, async (route) => {
      if (route.request().method() === "POST") await held
      await route.fallback()
    })

    await widget.getByRole("button", { name: "Create shipment" }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole("checkbox", { name: "Confirmed by phone" }).check()
    await dialog.getByRole("button", { name: "Create shipment" }).click()
    await expect.poll(() => presses.length).toBe(1)
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeEnabled()
    letThrough()
    await expect(dialog).toBeHidden()
    await page.unroute(`**${shipmentPath}`)
    await expect(row("Shiprocket order").locator("dd")).toHaveText(`AK-${order.display_id}`)
    await expect(row("Shipment")).toHaveCount(0)
    await expect(row("AWB").locator("dd")).toHaveText(/^\d{12}$/)
    await expect(row("Label").getByRole("link", { name: "Open label" })).toHaveAttribute(
      "href",
      /\.pdf$/
    )
    await expect(row("Confirmed by phone").locator("dd")).not.toHaveText("Not yet")
    await expect(widget.getByRole("button", { name: /shipment/ })).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  await test.step("downloads the invoice as a PDF with the dashboard's own session", async () => {
    const link = row("Invoice").getByRole("link", { name: "Download invoice" })
    await expect(row("Invoice").locator("dd")).toContainText(/AK\/\d{2}-\d{2}\/\d{6}/)
    const response = await page.request.get(String(await link.getAttribute("href")))
    expect(response.status()).toBe(200)
    expect(response.headers()["content-type"]).toBe("application/pdf")
  })
})

// A Packer (ADR-342) packs a cash-on-delivery order as runbook 6.3 has
// them do it: invited by the operator with that role alone, they sign in,
// land on Orders, open the order from the list, tick "Confirmed by phone"
// once the buyer has confirmed it, create its shipment from Order operations
// and download its invoice. The operator deletes the Packer's Admin user at
// the end, whatever happens.
test.skip("slice 76: a Packer opens a cash-on-delivery order from the orders list, confirms it by phone and creates its shipment from Order operations", async ({
  page,
}) => {
  // The piece's stock as the journey found it, which earlier shipments took from.
  await stock.set(stock.stocked)
  const order = await placeCodOrder(api, backend, HANDLE)
  // @ts-expect-error slice 76: the operator invites an Admin user with a role
  const { login, remove } = await invitedAdmin(api, backend, ["Packer"])
  const widget = page.getByRole("region", { name: "Order operations" })
  const row = (label: string) =>
    widget.locator("dl > div").filter({ has: page.locator("dt").getByText(label, { exact: true }) })
  try {
    await test.step("signs in at 390 px, lands on Orders and opens the order from the list", async () => {
      await signInToAdmin(page, login)
      await expect(page).toHaveURL(/\/app\/orders/)
      await page.getByText(`#${order.display_id}`, { exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`/app/orders/${order.id}`))
      await expect(row("Payment").locator("dd")).toHaveText("Cash on delivery")
      await expect(row("Confirmed by phone").locator("dd")).toHaveText("Not yet")
    })

    await test.step("ticks Confirmed by phone and creates the shipment: the invoice, the AWB and the label", async () => {
      await widget.getByRole("button", { name: "Create shipment" }).click()
      const dialog = page.getByRole("dialog", { name: "Create shipment", exact: true })
      await expect(dialog).toHaveAccessibleDescription(`Order #${order.display_id}`)
      await dialog.getByRole("checkbox", { name: "Confirmed by phone" }).check()
      await dialog.getByRole("button", { name: "Create shipment" }).click()
      await expect(dialog).toBeHidden()
      await expect(row("Shiprocket order").locator("dd")).toHaveText(`AK-${order.display_id}`)
      await expect(row("AWB").locator("dd")).toHaveText(/^\d{12}$/)
      await expect(row("Label").getByRole("link", { name: "Open label" })).toHaveAttribute(
        "href",
        /\.pdf$/
      )
      await expect(row("Confirmed by phone").locator("dd")).not.toHaveText("Not yet")
      await expect(widget.getByRole("button", { name: /shipment/ })).toBeHidden()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        390
      )
    })

    await test.step("downloads the invoice as a PDF with the dashboard's own session", async () => {
      const link = row("Invoice").getByRole("link", { name: "Download invoice" })
      await expect(row("Invoice").locator("dd")).toContainText(/AK\/\d{2}-\d{2}\/\d{6}/)
      const response = await page.request.get(String(await link.getAttribute("href")))
      expect(response.status()).toBe(200)
      expect(response.headers()["content-type"]).toBe("application/pdf")
    })
  } finally {
    await remove()
  }
})

// Medusa's own actions on the order's page (ADR-333): Cancel on a booked
// shipment's fulfilment, Mark as delivered and Cancel order, each pressed
// in the dashboard's own cards and read in Order operations without a
// reload. A mark on the window proves the page was never loaded again.

/** Marks the page, so a reload would lose the mark. */
const markPage = (page: Page) =>
  page.evaluate(() => {
    ;(window as Window & { __notReloaded?: boolean }).__notReloaded = true
  })

const stillMarked = (page: Page) =>
  page.evaluate(() => (window as Window & { __notReloaded?: boolean }).__notReloaded === true)

/** The "…" menu beside a heading of Medusa's own order page, and the item pressed in it. */
async function pressInMenuBeside(page: Page, heading: string, item: string) {
  await page
    .getByRole("heading", { name: heading, exact: true })
    .locator("xpath=ancestor::div[.//button[@aria-haspopup='menu']][1]")
    .locator("button[aria-haspopup='menu']")
    .click()
  await page.getByRole("menuitem", { name: item, exact: true }).click()
}

/** Medusa's "Are you sure?" prompt, answered Continue. */
async function confirmPrompt(page: Page) {
  const prompt = page.getByRole("alertdialog", { name: "Are you sure?" })
  await prompt.getByRole("button", { name: "Continue" }).click()
  await expect(prompt).toBeHidden()
}

test("Order operations follows Medusa's own Cancel on a fulfilment and Mark as delivered without a reload", async ({
  page,
}) => {
  // The piece's stock as the journey found it, which earlier shipments took from.
  await stock.set(stock.stocked)
  const order = await placeCodOrder(api, backend, HANDLE)
  const widget = page.getByRole("region", { name: "Order operations" })
  const row = (label: string) =>
    widget.locator("dl > div").filter({ has: page.locator("dt").getByText(label, { exact: true }) })

  await test.step("opens an order whose shipment is booked: the widget shows its AWB and label", async () => {
    const { parcel } = (await api.get(`/admin/orders/${order.id}/shipments`)) as {
      parcel: Record<string, number>
    }
    await api.post(`/admin/orders/${order.id}/shipments`, { parcel, cod_confirmed: true })
    await signInToAdmin(page)
    await page.goto(`/app/orders/${order.id}`)
    await expect(row("Shiprocket order").locator("dd")).toHaveText(`AK-${order.display_id}`)
    await expect(row("AWB").locator("dd")).toHaveText(/^\d{12}$/)
    await expect(row("Label").getByRole("link", { name: "Open label" })).toBeVisible()
    await expect(widget.getByRole("button", { name: /shipment/ })).toBeHidden()
    await markPage(page)
  })

  await test.step("cancels the fulfilment in Medusa's own card: the widget offers Create shipment again, with no AWB, label or tracking", async () => {
    await pressInMenuBeside(page, "Fulfillment #1", "Cancel")
    await confirmPrompt(page)
    await expect(widget.getByRole("button", { name: "Create shipment" })).toBeVisible()
    for (const label of ["Shiprocket order", "AWB", "Label", "Tracking"]) {
      await expect(row(label)).toHaveCount(0)
    }
    await expect(widget.getByRole("link", { name: "Open label" })).toHaveCount(0)
    await expect(widget.getByRole("link", { name: "Shiprocket tracking" })).toHaveCount(0)
    expect(await stillMarked(page)).toBe(true)
  })

  await test.step("creates the shipment again from the widget, as AK-<order>-2", async () => {
    await widget.getByRole("button", { name: "Create shipment" }).click()
    const dialog = page.getByRole("dialog", { name: "Create shipment", exact: true })
    await expect(dialog).toHaveAccessibleDescription(`Order #${order.display_id}`)
    await dialog.getByRole("button", { name: "Create shipment" }).click()
    await expect(dialog).toBeHidden()
    await expect(row("Shiprocket order").locator("dd")).toHaveText(`AK-${order.display_id}-2`)
    await expect(row("AWB").locator("dd")).toHaveText(/^\d{12}$/)
    await expect(row("Delivered")).toHaveCount(0)
  })

  // A cash parcel that hasn't left can't be marked as delivered (ADR 0192).
  await test.step("marks it shipped in Medusa's own form: the widget gains its Shipped row", async () => {
    await page.getByRole("button", { name: "Mark as shipped", exact: true }).click()
    const form = page.getByRole("dialog").filter({ hasText: "Mark fulfillment shipped" })
    await form.getByRole("button", { name: "Save", exact: true }).click()
    await expect(form).toBeHidden()
    await expect(row("Shipped").locator("dd")).toHaveText(/^\d{1,2}\s\S+ \d{4}, \d{2}:\d{2}$/)
    await expect(row("Delivered")).toHaveCount(0)
  })

  await test.step("marks it delivered in Medusa's own card: the widget gains its Delivered row", async () => {
    await page.getByRole("button", { name: "Mark as delivered", exact: true }).click()
    await confirmPrompt(page)
    await expect(row("Delivered").locator("dd")).toHaveText(/^\d{1,2}\s\S+ \d{4}, \d{2}:\d{2}$/)
    expect(await stillMarked(page)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
})

test("Order operations says a cash-on-delivery order cancelled on its page has nothing to ship, without a reload", async ({
  page,
}) => {
  // The piece's stock as the journey found it, which earlier shipments took from.
  await stock.set(stock.stocked)
  const order = await placeCodOrder(api, backend, HANDLE)
  const widget = page.getByRole("region", { name: "Order operations" })
  const row = (label: string) =>
    widget.locator("dl > div").filter({ has: page.locator("dt").getByText(label, { exact: true }) })

  await test.step("opens the unshipped order: the widget promises dispatch and waits for the phone confirmation", async () => {
    await signInToAdmin(page)
    await page.goto(`/app/orders/${order.id}`)
    await expect(row("Delivery promise").locator("dd")).toHaveText(/^Dispatch by /)
    await expect(row("Confirmed by phone").locator("dd")).toHaveText("Not yet")
    await expect(widget.getByRole("button", { name: "Create shipment" })).toBeVisible()
    await markPage(page)
  })

  await test.step("cancels the order in Medusa's own header: the widget says so, with no promise, phone row or Create shipment", async () => {
    await pressInMenuBeside(page, `#${order.display_id}`, "Cancel")
    await confirmPrompt(page)
    // The prompt closes as Medusa's cancel is sent, so the order's day of
    // cancelling is read once the cancel has landed.
    let canceledAt: string | null = null
    await expect
      .poll(async () => {
        const { order: cancelled } = (await api.get(
          `/admin/orders/${order.id}?fields=canceled_at`
        )) as { order: { canceled_at: string | null } }
        canceledAt = cancelled.canceled_at
        return canceledAt
      })
      .not.toBeNull()
    // The day it was cancelled, in India.
    const parts = new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "long",
      timeZone: "Asia/Kolkata",
    }).formatToParts(new Date(canceledAt!))
    const part = (type: string) => parts.find((candidate) => candidate.type === type)!.value
    await expect(
      widget.getByText(
        new RegExp(
          `^This order was cancelled on ${part("day")}\\s${part("month")}, so there's nothing to ship\\.$`
        )
      )
    ).toBeVisible()
    await expect(row("Delivery promise")).toHaveCount(0)
    await expect(row("Confirmed by phone")).toHaveCount(0)
    await expect(row("Payment").locator("dd")).toHaveText("Cash on delivery")
    await expect(widget.getByRole("button", { name: /shipment/ })).toBeHidden()
    expect(await stillMarked(page)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
})

// A refund that Razorpay took and its bank then failed (ADR 0199). Admin's own Refund is off once a
// payment was refunded in full, as every cancelled order's is, so the widget alone can send it again.
test("Order operations sends a cancelled order's refund again that the bank failed, where Admin's own Refund is off", async ({
  page,
}) => {
  // The piece's stock as the journey found it, which earlier shipments took from.
  await stock.set(stock.stocked)
  const order = await placePaidOrder(api, backend, HANDLE)
  const { order: read } = (await api.get(
    `/admin/orders/${order.id}?fields=payment_collections.payments.data`
  )) as {
    order: { payment_collections: { payments: { data: { razorpay_order_id: string } }[] }[] }
  }
  const atRazorpay = `${FAKES}/razorpay/_fake/orders/${read.payment_collections[0]!.payments[0]!.data.razorpay_order_id}`
  const bank = async (mode: "failed" | "processed") => {
    const answer = await backend.post(`${atRazorpay}/refunds`, { data: { mode } })
    expect(answer.ok()).toBe(true)
  }
  const refundsAtRazorpay = async () => {
    const { refunds } = (await (await backend.get(atRazorpay)).json()) as {
      refunds: { status: string; amount: number }[]
    }
    return refunds
  }
  const widget = page.getByRole("region", { name: "Order operations" })
  const failed = widget.getByText(/^Razorpay took a refund and failed it afterwards/)
  let amount = ""

  await test.step("cancels the order, and the bank fails its refund: the widget says what is still to go, and Admin's own Refund is off", async () => {
    await bank("failed")
    await api.post(`/admin/orders/${order.id}/cancel`, {})
    await signInToAdmin(page)
    await page.goto(`/app/orders/${order.id}`)
    await expect(failed).toBeVisible()
    amount = /so (₹[\d,]+) is still to go to the shopper/.exec(await failed.innerText())![1]!
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

    await page
      .getByRole("heading", { name: "Payments", exact: true })
      .locator("xpath=ancestor::div[.//button[@aria-haspopup='menu']][1]")
      .locator("button[aria-haspopup='menu']")
      .click()
    await expect(page.getByRole("menuitem", { name: "Refund", exact: true })).toBeDisabled()
    await page.keyboard.press("Escape")
  })

  await test.step("presses Send it again: Razorpay has one more refund of that amount, and nothing is left to press", async () => {
    await bank("processed")
    await markPage(page)
    await widget.getByRole("button", { name: `Send it again (${amount})` }).click()
    await expect(page.getByText(`Refund of ${amount} sent again`, { exact: true })).toBeVisible()
    await expect(failed).toHaveCount(0)
    await expect(widget.getByRole("button", { name: /Send it again/ })).toHaveCount(0)
    await expect(widget.getByRole("heading", { name: "Order operations" })).toBeFocused()
    expect(await stillMarked(page)).toBe(true)

    const [first, second, ...more] = await refundsAtRazorpay()
    expect(first!.status).toBe("failed")
    expect(second).toMatchObject({ status: "processed", amount: first!.amount })
    expect(more).toEqual([])
  })
})

// Medusa cancels an order whether or not Razorpay takes its refund, and its own message is green either way
// (ADR 0200). The money goes here as the follow-up job sends it, behind the page's back, and the page's
// clock is moved on by the minute after which the widget reads again.
test("Order operations says what a cancelled order has still to refund, until it has gone, without a reload", async ({
  page,
}) => {
  await stock.set(stock.stocked)
  const order = await placePaidOrder(api, backend, HANDLE)
  const { order: read } = (await api.get(
    `/admin/orders/${order.id}?fields=payment_collections.payments.id,payment_collections.payments.amount,payment_collections.payments.data`
  )) as {
    order: {
      payment_collections: {
        payments: { id: string; amount: number; data: { razorpay_order_id: string } }[]
      }[]
    }
  }
  const payment = read.payment_collections[0]!.payments[0]!
  const bank = async (mode: "refused" | "processed") => {
    const path = `${FAKES}/razorpay/_fake/orders/${payment.data.razorpay_order_id}/refunds`
    expect((await backend.post(path, { data: { mode } })).ok()).toBe(true)
  }
  const amount = `₹${payment.amount.toLocaleString("en-IN")}`
  const widget = page.getByRole("region", { name: "Order operations" })
  const still = widget.getByText(/ still to refund\./)
  const refund = widget
    .locator("dl > div")
    .filter({ has: page.locator("dt").getByText("Refund", { exact: true }) })

  await test.step("cancels the order while Razorpay refuses its refund: the widget says what is still to go", async () => {
    await bank("refused")
    await page.clock.install()
    await signInToAdmin(page)
    await page.goto(`/app/orders/${order.id}`)
    await expect(widget.getByRole("button", { name: "Create shipment" })).toBeVisible()
    await expect(still).toHaveCount(0)
    await markPage(page)
    await pressInMenuBeside(page, `#${order.display_id}`, "Cancel")
    await confirmPrompt(page)
    await expect(still).toHaveText(`${amount} still to refund. The store tries again by itself.`)
    await expect(refund).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  await test.step("goes once the money has: the widget has the refund in its place, and Medusa's Payments too", async () => {
    await bank("processed")
    await api.post(`/admin/payments/${payment.id}/refund`, { amount: payment.amount })
    await expect(still).toBeVisible()
    await page.clock.fastForward("01:00")
    await expect(still).toHaveCount(0)
    await expect(refund.locator("dd")).toHaveText(new RegExp(`^${amount}, processed`))
    await expect(page.getByText(/^- ₹/)).toBeVisible()
    expect(await stillMarked(page)).toBe(true)
  })
})

// A refund that never reached Razorpay, and one that its bank failed, wait for the operator (ADR 0200). The
// amounts: ₹200 that never arrives and that ₹150 left at Razorpay has no room for, so no wait of ten minutes
// is needed to know so, and then ₹50 that the bank fails.
test("Order operations lists a refund that never reached Razorpay until the operator dismisses it, and keeps Send it again on one that the bank failed", async ({
  page,
}) => {
  await stock.set(stock.stocked)
  const order = await placePaidOrder(api, backend, HANDLE)
  const { order: read } = (await api.get(
    `/admin/orders/${order.id}?fields=payment_collections.payments.id,payment_collections.payments.amount,payment_collections.payments.data`
  )) as {
    order: {
      payment_collections: {
        payments: {
          id: string
          amount: number
          data: { razorpay_order_id: string; razorpay_payment_id: string }
        }[]
      }[]
    }
  }
  const payment = read.payment_collections[0]!.payments[0]!
  const bank = async (mode: "away" | "failed" | "processed") => {
    const path = `${FAKES}/razorpay/_fake/orders/${payment.data.razorpay_order_id}/refunds`
    expect((await backend.post(path, { data: { mode } })).ok()).toBe(true)
  }
  /** Admin's Refund, as its form posts it: what it answers. */
  const refund = async (amount: number) =>
    (await page.request.post(`/admin/payments/${payment.id}/refund`, { data: { amount } })).status()
  const widget = page.getByRole("region", { name: "Order operations" })
  const unsent = widget.getByText(
    /^The ₹200 refund pressed in Admin on .* never reached Razorpay\./
  )
  const failed = widget.getByText(/^Razorpay took a refund and failed it afterwards, so ₹50 is/)
  const dismiss = (amount: string) =>
    widget.getByRole("button", { name: `Dismiss (${amount})`, exact: true })

  await test.step("lists the refund that never arrived, with what went back from Razorpay's dashboard since", async () => {
    await signInToAdmin(page)
    await bank("away")
    expect(await refund(200)).toBe(400)
    await bank("processed")
    const made = await backend.post(
      `${FAKES}/razorpay/payments/${payment.data.razorpay_payment_id}/refund`,
      {
        headers: {
          authorization: `Basic ${Buffer.from("rzp_test_byhand:any").toString("base64")}`,
        },
        data: { amount: (payment.amount - 150) * 100 },
      }
    )
    expect(made.ok(), await made.text()).toBe(true)
    // The press reads of the dashboard's, and sends nothing.
    expect(await refund(50)).toBe(400)

    await page.goto(`/app/orders/${order.id}`)
    await expect(unsent).toBeVisible()
    await expect(unsent).toContainText(
      `₹${payment.amount - 150} went back from Razorpay's dashboard since`
    )
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  await test.step("dismisses it, and the line goes without a reload", async () => {
    await markPage(page)
    await dismiss("₹200").click()
    await expect(
      page.getByText("Dismissed: Sentry tells you no more of that refund", { exact: true })
    ).toBeVisible()
    await expect(unsent).toHaveCount(0)
    await expect(widget.getByRole("heading", { name: "Order operations" })).toBeFocused()
    expect(await stillMarked(page)).toBe(true)
  })

  await test.step("dismisses the one that the bank failed: the line says so, and Send it again stays", async () => {
    await bank("failed")
    expect(await refund(50)).toBe(200)
    await page.reload()
    await expect(failed).toBeVisible()
    await dismiss("₹50").click()
    await expect(failed).toContainText(/Its daily report was dismissed on \d+\s\w+\.$/)
    await expect(dismiss("₹50")).toHaveCount(0)
    await expect(widget.getByRole("button", { name: "Send it again (₹50)" })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
})
