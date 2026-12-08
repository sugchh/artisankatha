import { expect, test } from "@playwright/test"

import {
  enlargeText,
  expectAccessible,
  expectPageHeading,
  expectTextInsideBoxes,
} from "../browse/checks"
import { registerCiShopper } from "../ci-shopper"

// Sign in's way back (ADR 0092), the store's own case: the old account.spec.ts reads Google and
// the emailed code, and comes with them in round 3. A shopper who isn't signed in presses Checkout
// and lands on "Sign in to check out", with Create an account as a button under Sign in. A wrong
// password comes back under the password with the email filled in again, and the right one
// returns to the checkout with the bag. Each run registers a shopper of its own.

const PIECE = "/products/sky-blue-floral-diary"

test("Checkout sends a shopper who isn't signed in to Sign in, which returns to the checkout with the bag", async ({
  page,
  request,
}) => {
  const shopper = await registerCiShopper(request)
  const main = page.getByRole("main")

  await page.goto(PIECE)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  const drawer = page.getByRole("dialog", { name: "Added to your bag" })
  await expect(drawer.getByRole("link", { name: "Checkout" })).toHaveAttribute(
    "href",
    "/login?next=%2Fcheckout"
  )
  await drawer.getByRole("link", { name: "View bag" }).click()
  await expectPageHeading(page, /^Your bag/)
  await page.getByRole("link", { name: "Checkout" }).click()

  await expect(page).toHaveURL("/login?next=%2Fcheckout")
  await expectPageHeading(page, "Sign in to check out")
  await expect(main.getByText("Your bag is still here.")).toBeVisible()
  // A new shopper's way in is a button under Sign in, keeping the way back (the old Issue 406).
  await expect(main.getByRole("link", { name: "Create an account" })).toHaveAttribute(
    "href",
    "/register?next=%2Fcheckout"
  )
  await expectAccessible(page)

  // A wrong password comes back under the password, with the email filled in again in lower case.
  await main.getByLabel("Email").fill(shopper.email.toUpperCase())
  await main.getByLabel("Password").fill("not the password")
  await main.getByRole("button", { name: "Sign in" }).click()
  await expect(page).toHaveURL("/login?error=invalid_credentials&next=%2Fcheckout")
  const password = main.getByLabel("Password")
  await expect(password).toBeFocused()
  await expect(password).toHaveAttribute("aria-invalid", "true")
  await expect(password).toHaveAccessibleDescription(
    "That email and password don't match. Try again, or set a new password."
  )
  await expect(main.getByLabel("Email")).toHaveValue(shopper.email)
  await expect(password).toHaveValue("")
  await expectAccessible(page)

  // On a phone with the text at twice its size, the form and its sentence stay inside the screen.
  // The header is wider than that screen at this size, an older Issue, so the form's box is read.
  const { width, height } = page.viewportSize()!
  await page.setViewportSize({ width: 360, height: 740 })
  await enlargeText(page, 200)
  // Next.js keeps the pages left behind in the document, hidden, each with its forms (ADR 0048).
  const signIn = page.getByRole("button", { name: "Sign in" })
  const form = (await main.locator("form").filter({ has: signIn }).boundingBox())!
  expect(form.x).toBeGreaterThanOrEqual(0)
  expect(form.x + form.width).toBeLessThanOrEqual(360)
  await expectTextInsideBoxes(page)
  await enlargeText(page, 100)
  await page.setViewportSize({ width, height })

  // The right password returns to the checkout, with the bag's piece in the order.
  await password.fill(shopper.password)
  await signIn.click()
  await expect(page).toHaveURL("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(page.getByRole("region", { name: "Your order" })).toContainText("1 piece")
})
