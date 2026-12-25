import { expect, test } from "@playwright/test"

import { expectPageHeading } from "../browse/checks"
import { freshMobile, signInCiShopper } from "../ci-shopper"
import { EDGE_IP_HEADER, freshAddress } from "../stack/addresses"
import {
  fakeOrder,
  installCheckoutFakes,
  openedCheckouts,
  payAtFake,
  payHeldCheckout,
} from "./fakes"
import { checkoutFrom, fillAddress, openedOrders, payButton } from "./journey"

// A shopper pays online through the fake Razorpay (ADR 0118), the store's own case. Pay starts the
// bag's payment attempt, which holds the piece and asks the fake for an order (ADR 0137);
// Playwright serves the fake Checkout in place of Razorpay's script, the test pays there as the
// shopper would, and the confirm checks the signature and the payment with the fake before it
// places the order. No request leaves this machine. Each case orders a piece that no other case reads.
//
// The second and third are a payment that the browser never heard of (ADR 0196): its window closed while
// the bank had the shopper, and the money came all the same.

const ORDERED = "/products/blue-coral-chevron-diary"
const PAID_UNHEARD = {
  Pay: "/products/royal-blue-geometric-spectacle-case",
  "Place order": "/products/yellow-brown-handled-woven-tray",
} as const

// An address of this file's own: without one, every case's presses of Pay count as one shopper's.
test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

test("a shopper pays online through the fake Razorpay, and the order is placed", async ({
  page,
}) => {
  const context = page.context()
  await signInCiShopper(context)
  // The fake Checkout stays open until the test pays, so the test reads what it was opened with.
  await installCheckoutFakes(context, "hold")
  const main = page.getByRole("main")
  await page.goto(ORDERED)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")

  await main.getByLabel("Mobile number").fill(freshMobile())
  // A PIN code the fake Shiprocket serves: the payment starts only for one a courier serves.
  await main.getByLabel("PIN code").fill("700029")
  await main.getByLabel("City or district").fill("Kolkata")
  await main.getByLabel("State").selectOption("West Bengal")
  await main.getByLabel("House, flat or building").fill("Flat 4B")
  await main.getByLabel("Street, area or locality").fill("12 Lake Road")
  await expect(main.getByRole("radio", { name: /^Pay online/ })).toBeChecked()
  await main.getByRole("button", { name: /^Pay / }).click()

  // The window opened on an order that the backend made at the fake, and not at Razorpay. The
  // Delivery panel's region is a status as well, so the press's words are found by their own.
  await expect(
    main.getByRole("status").filter({ hasText: "Pay in the window over this page." })
  ).toBeVisible()
  const opened = await openedCheckouts(page)
  expect(opened).toHaveLength(1)
  const { order_id: orderId, amount, timeout } = opened[0]!
  expect((await fakeOrder(orderId)).order.status).toBe("created")
  // Pay holds the piece while the window is open, and the window closes itself when the hold does.
  await expect(page.locator("[data-hold-bar]")).toBeVisible()
  expect(timeout).toBeGreaterThan(590)
  expect(timeout).toBeLessThanOrEqual(600)

  await payHeldCheckout(page)
  await expectPageHeading(page, /^Order AK-\d+$/)
  // The hold ended with the payment, and its bar went with the checkout.
  await expect(page.locator("[data-hold-bar]").filter({ visible: true })).toHaveCount(0)
  await expect(main.getByText("Online payment.").filter({ visible: true })).toBeVisible()
  const { order, refunds } = await fakeOrder(orderId)
  expect(order).toMatchObject({ status: "paid", amount })
  expect(refunds).toEqual([])
})

for (const way of ["Pay", "Place order"] as const) {
  test(`a payment that came after its window closed opens its order when ${way} is pressed`, async ({
    page,
  }) => {
    await installCheckoutFakes(page.context(), "dismiss")
    await checkoutFrom(page, PAID_UNHEARD[way])
    await fillAddress(page)
    const main = page.getByRole("main")
    await payButton(page).click()
    await expect.poll(async () => (await openedOrders(page)).length).toBe(1)
    const [orderId = ""] = await openedOrders(page)
    await expect(main.getByRole("status").filter({ hasText: "You closed" })).toBeVisible()
    await payAtFake(orderId)

    if (way === "Pay") {
      await payButton(page).click()
    } else {
      await main.getByRole("radio", { name: /^Cash on delivery/ }).check()
      await main.getByRole("button", { name: "Place order" }).click()
    }

    await expectPageHeading(page, /^Order AK-\d+$/)
    await expect(main.getByText("Online payment.").filter({ visible: true })).toBeVisible()
    // No second window opened, and Razorpay has the one payment, which nobody gave back.
    expect(await openedOrders(page)).toEqual([orderId])
    const { payments, refunds } = await fakeOrder(orderId)
    expect(payments).toHaveLength(1)
    expect(refunds).toEqual([])
  })
}
