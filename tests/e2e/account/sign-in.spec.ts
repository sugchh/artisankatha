import { expect, test } from "@playwright/test"

import {
  enlargeText,
  expectAccessible,
  expectPageHeading,
  expectTextInsideBoxes,
} from "../browse/checks"
import { registerCiShopper, signInCiShopper } from "../ci-shopper"
import { BACKEND, STOREFRONT } from "../stack/addresses"

// Sign in's way back (ADR 0092), the store's own case: the old account.spec.ts reads Google and
// the emailed code, and comes with them in round 3. A shopper who isn't signed in presses Checkout
// and lands on "Sign in to check out", with Create an account as a button under Sign in. A wrong
// password comes back under the password with the email filled in again, and the right one
// returns to the checkout with the bag. Each run registers a shopper of its own. Every page that
// needs the shopper goes through /login/ended, which drops a session Medusa refuses and keeps the
// bag (ADR 0094). A shopper already signed in never sees Sign in or Register: each sends them on,
// and Sign out brings both forms back (ADR 0133).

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
  await main.getByLabel("Password", { exact: true }).fill("not the password")
  await main.getByRole("button", { name: "Sign in" }).click()
  await expect(page).toHaveURL("/login?error=invalid_credentials&next=%2Fcheckout")
  const password = main.getByLabel("Password", { exact: true })
  await expect(password).toBeFocused()
  await expect(password).toHaveAttribute("aria-invalid", "true")
  await expect(password).toHaveAccessibleDescription(
    "That email and password don't match. Try again, or set a new password."
  )
  await expect(main.getByLabel("Email")).toHaveValue(shopper.email)
  await expect(password).toHaveValue("")
  await expectAccessible(page)

  // On a phone with the text at twice its size, the form and its sentence stay inside the screen.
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

test("A session Medusa refuses goes through /login/ended to Sign in, which says so, and the bag stays", async ({
  page,
  context,
}) => {
  const shopper = await registerCiShopper(context.request)
  const main = page.getByRole("main")
  await page.goto(PIECE)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()

  // The shopper's own token with its signature changed: the claims still read as a session, and
  // Medusa refuses it.
  const signedIn = await context.request.post(`${BACKEND}/auth/customer/emailpass`, {
    data: shopper,
  })
  expect(signedIn.ok(), await signedIn.text()).toBe(true)
  const { token } = (await signedIn.json()) as { token: string }
  const forged = token.replace(/[^.]+$/, "forged")
  await context.addCookies([
    { name: "ak_jwt", value: forged, url: STOREFRONT, httpOnly: true, sameSite: "Lax" },
  ])

  await page.goto("/account")
  await expect(page).toHaveURL("/login?session=ended")
  await expectPageHeading(page, "Sign in")
  await expect(main.getByText("You've been signed out.")).toBeVisible()
  await expect(main.getByText("Sign in again to carry on.")).toBeVisible()
  const names = (await context.cookies(STOREFRONT)).map((cookie) => cookie.name)
  expect(names).not.toContain("ak_jwt")
  expect(names).toContain("ak_cart")
  await expectAccessible(page)

  // Signing in again comes back to the account.
  await main.getByLabel("Email").fill(shopper.email)
  await main.getByLabel("Password", { exact: true }).fill(shopper.password)
  await main.getByRole("button", { name: "Sign in" }).click()
  await expect(page).toHaveURL("/account")
  await expectPageHeading(page, "Your orders")
})

// Lesson 87's way back failed here: Next.js's router replayed the account's old redirect once Sign
// in returned to it, so the shopper landed on Sign in again, signed in (ADR 0094).
test("A shopper who opens the account signed out comes back to it once signed in", async ({
  page,
  request,
}) => {
  const shopper = await registerCiShopper(request)
  const main = page.getByRole("main")

  await page.goto("/account")
  await expect(page).toHaveURL("/login")
  await main.getByLabel("Email").fill(shopper.email)
  await main.getByLabel("Password", { exact: true }).fill(shopper.password)
  await main.getByRole("button", { name: "Sign in" }).click()

  await expect(page).toHaveURL("/account")
  await expectPageHeading(page, "Your orders")
})

test("A signed-in shopper never sees Sign in or Create an account: each goes on to the page asked for, or to the account", async ({
  page,
  request,
}) => {
  const shopper = await registerCiShopper(request)
  const main = page.getByRole("main")

  await page.goto("/register")
  await main.getByRole("link", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL("/login")
  // Next.js keeps Register in the document, hidden, with its own Email (ADR 0048).
  await main.getByLabel("Email").filter({ visible: true }).fill(shopper.email)
  await main
    .getByLabel("Password", { exact: true })
    .filter({ visible: true })
    .fill(shopper.password)
  await main.getByRole("button", { name: "Sign in" }).click()
  await expect(page).toHaveURL("/account")

  // Back passes the two forms the shopper came through, Sign in then Register, and stays on the
  // account.
  await page.goBack()
  await expect(page).toHaveURL("/account")
  await page.goBack()
  await expect(page).toHaveURL("/account")
  await expectPageHeading(page, "Your orders")

  const ways = [
    ["/login", "/account"],
    ["/register", "/account"],
    ["/login?next=%2Fbag", "/bag"],
    ["/register?next=%2Fbag", "/bag"],
  ] as const
  for (const [path, landing] of ways) {
    await page.goto(path)
    await expect(page).toHaveURL(landing)
  }

  // Forgot stays open: a shopper who is signed in may still want a new password.
  await page.goto("/forgot-password")
  await expectPageHeading(page, "Forgot your password?")
})

// The router keeps a page's redirect (ADR 0094), so Sign in, once it has sent a signed-in shopper
// on in the page, must show its form again after Sign out.
test("After Sign out, Sign in and Create an account show their forms again, though Sign in had sent the shopper on", async ({
  page,
  context,
}) => {
  await signInCiShopper(context)
  const main = page.getByRole("main")

  await page.goto("/forgot-password")
  await main.getByRole("link", { name: "Back to sign in" }).click()
  await expect(page).toHaveURL("/account")
  // Below 1,440 px Sign out ends Your details (ADR 0136), reached in the page, as Sign in was.
  await page
    .getByRole("navigation", { name: "Your account" })
    .getByRole("link", { name: "Your details" })
    .click()
  await main
    .getByRole("region", { name: "Sign out" })
    .getByRole("button", { name: "Sign out" })
    .click()
  await expect(page).toHaveURL("/")

  await page.getByRole("banner").getByRole("link", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL("/login")
  await expectPageHeading(page, "Sign in")
  await expect(main.getByRole("button", { name: "Sign in" })).toBeVisible()
  await main.getByRole("link", { name: "Create an account" }).click()
  await expect(page).toHaveURL("/register")
  await expectPageHeading(page, "Create an account")
  await expect(main.getByRole("button", { name: "Create account" })).toBeVisible()
})

// Next.js keeps a page that was left and shows it at Back. forms-kept.test.tsx has the form's own cases.
test("Sign in holds the email at Back and never the password, says no old refusal there, and shows the next person no email", async ({
  page,
  context,
}) => {
  const shopper = await registerCiShopper(context.request)
  const main = page.getByRole("main")
  // Next.js keeps the forms of earlier pages in the document, hidden (ADR 0048).
  const email = main.getByLabel("Email").filter({ visible: true })
  const password = main.getByLabel("Password", { exact: true }).filter({ visible: true })
  const signIn = main.getByRole("button", { name: "Sign in" })
  const said = (words: string) => main.getByText(words).filter({ visible: true })
  const leaveAndGoBack = async () => {
    await main.getByRole("link", { name: "Forgot your password?" }).click()
    await expectPageHeading(page, "Forgot your password?")
    await page.goBack()
    await expectPageHeading(page, "Sign in")
  }

  await page.goto("/login")
  await email.fill(shopper.email)
  await password.fill("not the password")
  await leaveAndGoBack()
  await expect(email).toHaveValue(shopper.email)
  await expect(password).toHaveValue("")

  await password.fill("not the password")
  await signIn.click()
  await expect(said("That email and password don't match.")).toBeVisible()
  await leaveAndGoBack()
  await expect(page).toHaveURL("/login?error=invalid_credentials")
  await expect(email).toHaveValue(shopper.email)
  await expect(said("That email and password don't match.")).toHaveCount(0)
  await expect(password).not.toHaveAttribute("aria-invalid", "true")

  // The same refusal of a new press shows.
  await password.fill("not the password")
  await signIn.click()
  await expect(said("That email and password don't match.")).toBeVisible()

  // A refusal over the form goes too, and a press that got no answer.
  await page.goto("/login?error=google")
  await expect(said("We couldn't sign you in with Google.")).toBeVisible()
  await leaveAndGoBack()
  await expect(said("We couldn't sign you in with Google.")).toHaveCount(0)
  await expectAccessible(page)
  await email.fill(shopper.email)
  await password.fill(shopper.password)
  await context.setOffline(true)
  await signIn.click()
  await expect(said("We didn't hear back from the stall")).toBeVisible()
  await context.setOffline(false)
  await leaveAndGoBack()
  await expect(said("We didn't hear back from the stall")).toHaveCount(0)
  await expect(email).toHaveValue(shopper.email)
  await expect(password).toHaveValue("")

  // The shopper signs in, and signs out in the page: whoever has the browser next reads no email.
  await password.fill(shopper.password)
  await signIn.click()
  await expect(page).toHaveURL("/account")
  await page
    .getByRole("navigation", { name: "Your account" })
    .getByRole("link", { name: "Your details" })
    .click()
  await main
    .getByRole("region", { name: "Sign out" })
    .getByRole("button", { name: "Sign out" })
    .click()
  await expect(page).toHaveURL("/")
  await page.getByRole("banner").getByRole("link", { name: "Sign in", exact: true }).click()
  await expectPageHeading(page, "Sign in")
  await expect(email).toHaveValue("")
  await expect(password).toHaveValue("")
})
