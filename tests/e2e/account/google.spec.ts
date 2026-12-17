import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"

import { expectAccessible, expectPageHeading } from "../browse/checks"
import { installTurnstileFake } from "../checkout/fakes"
import { registerCiShopper } from "../ci-shopper"
import { newestText } from "../inbox"
import { EDGE_IP_HEADER, freshAddress } from "../stack/addresses"
import { googleCode, playGoogle } from "./google"

// Continue with Google (ADR 0134), the store's own cases: the old account.spec.ts reads the emailed
// code and Google together, and comes in round 4. A route plays Google's page and sends the browser
// back with a code the fake Google signs; the backend checks it with the fake through
// stack/google.mjs. A new shopper comes back signed in where the sign-in started, with the bag. A
// Google sign-in with a password account's Gmail address joins that account and emails the notice
// once; on an address Google doesn't host it is sent to sign in with the password. A state nobody
// issued comes back to Sign in with one line. Register answers an email whose account Google made.
// Inside Instagram's browser a line stands in Google's place. A notice is read inside main:
// Next.js's route announcer is an alert too, once the page has hydrated.

const PIECE = "/products/sky-blue-floral-diary"
const INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 351.0.0.30.104 (iPhone14,7; iOS 17_6; en_IN; en-IN; scale=3.00; 1170x2532; 645187421)"

// Each run's browser at an address of its own, as the edge would name it, so Register's limit on
// tries counts no run against another (ADR 0091).
test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

test("Continue with Google signs a new shopper in from Sign in to check out, and returns to the checkout with the bag", async ({
  page,
  context,
}) => {
  const main = page.getByRole("main")
  await page.goto(PIECE)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()

  await page.goto("/login?next=%2Fcheckout")
  const google = main.getByRole("link", { name: "Continue with Google" })
  await expect(google).toHaveAttribute("href", "/login/google?next=%2Fcheckout")
  await expect(main.getByText("or", { exact: true })).toBeVisible()
  await expectAccessible(page)

  await playGoogle(context, googleCode())
  await google.click()

  await expect(page).toHaveURL("/checkout")
  await expectPageHeading(page, "Check out")
  await expect(page.getByRole("region", { name: "Your order" })).toContainText("1 piece")
})

test("a Google sign-in with a password account's Gmail address joins that account, and emails the notice", async ({
  page,
  context,
  request,
}) => {
  const shopper = await registerCiShopper(request, `ci-shopper-${randomUUID()}@gmail.com`)

  await playGoogle(context, googleCode(shopper.email))
  await page.goto("/login")
  await page.getByRole("main").getByRole("link", { name: "Continue with Google" }).click()

  await expect(page).toHaveURL("/account")
  const text = await newestText(shopper.email, "You can now sign in with Google")
  expect(text).toContain("Test, you signed in with Google using this account's email")
  expect(text).toContain("Your password still works too.")
})

test("a Google sign-in on a password account's address that Google doesn't host is sent to sign in with the password", async ({
  page,
  context,
  request,
}) => {
  const shopper = await registerCiShopper(request)

  await playGoogle(context, googleCode(shopper.email))
  await page.goto("/login?next=%2Fcheckout")
  await page.getByRole("main").getByRole("link", { name: "Continue with Google" }).click()

  await expect(page).toHaveURL("/login?error=account_exists&next=%2Fcheckout")
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "There's already an account with this email. Sign in, or set a new password."
  )
  await expectAccessible(page)
})

test("a state nobody issued comes back to Sign in with one line, and signs nobody in", async ({
  page,
  context,
}) => {
  await playGoogle(context, googleCode(), "a-state-nobody-issued")
  await page.goto("/login?next=%2Fcheckout")
  await page.getByRole("main").getByRole("link", { name: "Continue with Google" }).click()

  await expect(page).toHaveURL("/login?error=google&next=%2Fcheckout")
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "We couldn't sign you in with Google. Please try again, or use your email and password."
  )
  const google = page.getByRole("main").getByRole("link", { name: "Continue with Google" })
  await expect(google).toBeFocused()
  await expect(google).toHaveAccessibleDescription(
    "We couldn't sign you in with Google. Please try again, or use your email and password."
  )
  await expectPageHeading(page, "Sign in to check out")
  await expectAccessible(page)
})

test("Register answers an email whose account Google made, under the email", async ({
  page,
  context,
  browser,
}) => {
  const email = `google-${randomUUID()}@artisankatha.test`
  await playGoogle(context, googleCode(email))
  await page.goto("/login")
  await page.getByRole("main").getByRole("link", { name: "Continue with Google" }).click()
  await expect(page).toHaveURL("/account")

  // Another browser, signed out, registers the same email.
  const other = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() },
  })
  await installTurnstileFake(other)
  const register = await other.newPage()
  await register.goto("/register")
  const main = register.getByRole("main")
  await main.getByLabel("First name").fill("Asha")
  await main.getByLabel("Last name").fill("Sen")
  await main.getByLabel("Email").fill(email)
  await main.getByLabel("Password", { exact: true }).fill("quiet-lantern-river")
  await main.getByRole("button", { name: "Create account" }).click()

  await expect(register).toHaveURL("/register?error=signs_in_with_google")
  const field = main.getByLabel("Email")
  await expect(field).toBeFocused()
  await expect(field).toHaveAccessibleDescription("This email signs in with Google.")
  await other.close()
})

test("inside Instagram's browser, Sign in and Register put a line in Google's place", async ({
  browser,
}) => {
  const instagram = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    userAgent: INSTAGRAM,
  })
  const page = await instagram.newPage()
  for (const path of ["/login", "/register"]) {
    await page.goto(path)
    const main = page.getByRole("main")
    await expect(
      main.getByText(
        "Google sign-in doesn't work inside Instagram. Use your email, or open this page in your browser."
      )
    ).toBeVisible()
    await expect(main.getByRole("link", { name: "Continue with Google" })).toHaveCount(0)
    await expect(main.getByLabel("Email")).toBeVisible()
    await expectAccessible(page)
  }
  await instagram.close()
})
