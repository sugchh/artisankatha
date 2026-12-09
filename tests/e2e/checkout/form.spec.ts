import { expect, test } from "@playwright/test"

import { expectAccessible, expectPageHeading } from "../browse/checks"
import { signInCiShopper } from "../ci-shopper"

// The checkout's refusals by field (ADR 0095), the store's own case. The old checkout.spec.ts
// reads the hold, Razorpay's fake and the email, and comes with them in round 4. Its case "a failed
// submit lists what to fix and moves focus to the list, keeping every field" is this one, with the
// landmark kept as well. Each run signs a shopper of its own in, and orders nothing.

const PIECE = "/products/sky-blue-floral-diary"

test("a failed submit lists what to fix and moves focus to the list, keeping every field", async ({
  page,
}) => {
  await signInCiShopper(page.context())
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

  // The phone and the seven empty fields, in the form's order.
  const summary = main.locator('[aria-labelledby$="-problems"]')
  await expect(summary).toBeFocused()
  await expect(summary).toContainText(/^Fix 8 things to continue/)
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
