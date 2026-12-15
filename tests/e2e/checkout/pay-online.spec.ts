import { expect, test } from "@playwright/test"

import { expectPageHeading } from "../browse/checks"
import { signInCiShopper } from "../ci-shopper"
import { fakeOrder, installCheckoutFakes, openedCheckouts, payHeldCheckout } from "./fakes"

// A shopper pays online through the fake Razorpay (ADR 0118), the store's own case. The backend
// asks the fake for an order, Playwright serves the fake Checkout in place of Razorpay's script,
// the test pays there as the shopper would, and the backend checks the signature and the payment
// with the fake before it places the order. No request leaves this machine. It orders a diary that
// no other case reads.

const ORDERED = "/products/blue-coral-chevron-diary"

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

  await main.getByLabel("Mobile number").fill("98765 43210")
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
  const { order_id: orderId, amount } = opened[0]!
  expect((await fakeOrder(orderId)).order.status).toBe("created")

  await payHeldCheckout(page)
  await expectPageHeading(page, /^Order \d+$/)
  await expect(main.getByText("Online payment.").filter({ visible: true })).toBeVisible()
  const { order, refunds } = await fakeOrder(orderId)
  expect(order).toMatchObject({ status: "paid", amount })
  expect(refunds).toEqual([])
})
