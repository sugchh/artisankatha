import { expect, test } from "@playwright/test"

import { expectAccessible, expectPageHeading } from "../browse/checks"
import { freshMobile, signInCiShopper } from "../ci-shopper"
import { installCheckoutFakes, installTurnstileFake } from "./fakes"
import { checkoutFrom, fillAddress } from "./journey"

// The checkout's refusals by field (ADR 0095) and its saved addresses (ADR 0096), the store's own
// cases. The old checkout.spec.ts reads the hold and the email, and comes with them
// in round 4. Its case "a failed submit lists what to fix and moves focus to the list, keeping every
// field" is the first here, with the landmark kept as well. Each case signs a shopper of its own in.
// The second orders a diary twice, which no other case reads, in cash, and the third a spectacle case.

const PIECE = "/products/sky-blue-floral-diary"
const ORDERED = "/products/black-terracotta-pattern-diary"
const PRESSED = "/products/scarlet-spiral-spectacle-case"

test("a failed submit lists what to fix and moves focus to the list, keeping every field", async ({
  page,
}) => {
  await signInCiShopper(page.context())
  // Pay online is chosen, so the press fetches Razorpay's script: the fake one answers (ADR 0118).
  await installCheckoutFakes(page.context(), "dismiss")
  const main = page.getByRole("main")
  await page.goto(PIECE)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")

  const phone = main.getByLabel("Mobile number")
  const landmark = main.getByLabel("Landmark")
  await phone.fill("12345")
  await landmark.fill("Opposite the lake")
  await main.getByRole("button", { name: /^(Pay|Place order)/ }).click()

  // The phone and the five empty fields, in the form's order. The names start as the account's.
  const summary = main.locator('[aria-labelledby$="-problems"]')
  await expect(summary).toBeFocused()
  await expect(summary).toContainText(/^Fix 6 things to continue/)
  const fix = summary.getByRole("link", { name: "Enter a 10-digit mobile number." })
  await expect(fix).toBeVisible()
  await expect(phone).toHaveValue("12345")
  await expect(phone).toHaveAttribute("aria-invalid", "true")
  await expect(phone).toHaveAccessibleDescription(
    "10 digits. For the courier, if they need to reach you. Enter a 10-digit mobile number."
  )
  await expect(landmark).toHaveValue("Opposite the lake")
  await expect(landmark).not.toHaveAttribute("aria-invalid", "true")
  await expectAccessible(page)

  await fix.click()
  await expect(phone).toBeFocused()

  // A corrected field is no longer marked wrong, and the summary goes with the first edit.
  await phone.fill("9876543210")
  await expect(phone).not.toHaveAttribute("aria-invalid", "true")
  await expect(summary).toHaveCount(0)
})

test("an address saved at one order is chosen at the next, which asks for nothing again", async ({
  page,
}) => {
  await signInCiShopper(page.context())
  // Cash on delivery runs the security check, played by its fake, which Place order waits for
  // (ADR 0135).
  await installTurnstileFake(page.context())
  const main = page.getByRole("main")
  const checkOut = async () => {
    await page.goto(ORDERED)
    await main.getByRole("button", { name: "Add to bag", exact: true }).click()
    await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
    await page.goto("/checkout")
    await expectPageHeading(page, "Check out")
  }
  const placeOrder = async () => {
    // The fake Razorpay adds "Pay online" (ADR 0118), which comes first, so the case chooses cash.
    await main.getByRole("radio", { name: /^Cash on delivery/ }).check()
    await main.getByRole("button", { name: "Place order" }).click()
    await expectPageHeading(page, /^Order AK-\d+$/)
  }

  // The first order: no address is saved, so a new one's fields show, with the box ticked.
  await checkOut()
  await expect(main.getByRole("radio", { name: "A new address" })).toHaveCount(0)
  await expect(main.getByLabel("First name")).toHaveValue("Test")
  await expect(main.getByRole("checkbox", { name: "Save to my addresses" })).toBeChecked()
  const mobile = freshMobile()
  await main.getByLabel("Mobile number").fill(mobile)
  // A PIN code the fake Shiprocket serves with cash on delivery, which waits for its answer.
  await main.getByLabel("PIN code").fill("700029")
  await main.getByLabel("City or district").fill("Kolkata")
  await main.getByLabel("State").selectOption("West Bengal")
  await main.getByLabel("House, flat or building").fill("Flat 4B")
  await main.getByLabel("Street, area or locality").fill("12 Lake Road")
  await main.getByLabel("Landmark").fill("Opposite the lake")
  await placeOrder()

  // The next: the saved address is chosen, its fields are put away, and the number is the account's.
  await checkOut()
  const saved = main.getByRole("radio", { name: /^Test Shopper Flat 4B, 12 Lake Road/ })
  await expect(saved).toBeChecked()
  await expect(main.getByRole("radio", { name: "A new address" })).not.toBeChecked()
  await expect(main.getByLabel("House, flat or building")).toBeHidden()
  await expect(main.getByRole("checkbox", { name: "Save to my addresses" })).toHaveCount(0)
  await expect(main.getByLabel("Mobile number")).toHaveValue(mobile)
  await expectAccessible(page)
  await placeOrder()
  // The order went to the saved address. Next.js keeps the checkout in the document, hidden.
  await expect(main.getByText("Opposite the lake").filter({ visible: true })).toBeVisible()
})

// One press reads the bag while another turns it into an order, wherever the two meet (ADR 0100).
test("Place order sent four times within half a second makes one order, and each of them opens it", async ({
  page,
}) => {
  await installTurnstileFake(page.context())
  await checkoutFrom(page, PRESSED)
  await fillAddress(page)
  const main = page.getByRole("main")
  await main.getByRole("radio", { name: /^Cash on delivery/ }).check()

  // The page's own press is kept back, and sent on four times as the browser would have sent it.
  const presses = page.waitForRequest((sent) => (sent.postData() ?? "").includes("payment_mode"))
  await page.route("**/checkout", (route) =>
    (route.request().postData() ?? "").includes("payment_mode") ? undefined : route.continue()
  )
  await main.getByRole("button", { name: "Place order" }).click()
  const press = await presses
  const { ":authority": _, "content-length": __, ...headers } = await press.allHeaders()
  const data = press.postDataBuffer()!
  const answers = await Promise.all(
    Array.from({ length: 4 }, async (_press, at) => {
      await new Promise((ok) => setTimeout(ok, at * 150))
      const answer = await page.request.post(press.url(), { headers, data, maxRedirects: 0 })
      return answer.headers()["x-action-redirect"] ?? `${answer.status()}`
    })
  )

  expect(answers[0]).toMatch(/^\/order\/confirmed\/order_\w+/)
  expect(answers).toEqual(Array(4).fill(answers[0]))
})
