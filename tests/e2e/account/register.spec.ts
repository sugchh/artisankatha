import { randomUUID } from "node:crypto"

import { expect, test, type Page } from "@playwright/test"

import {
  enlargeText,
  expectAccessible,
  expectPageHeading,
  expectTextInsideBoxes,
} from "../browse/checks"
import { installTurnstileFake, recordCloudflare } from "../checkout/fakes"
import { codeFor } from "../inbox"
import { BACKEND, CLIENT_IP_HEADER, EDGE_IP_HEADER, freshAddress } from "../stack/addresses"

// Register's refusals by field (ADR 0088), its emailed code (ADR 0130), its limit on tries (ADR
// 0091) and its security check (ADR 0135), the store's own cases: the old register.spec.ts reads
// the account's pages (slice 56) and the visitor count (slice 79) too, and comes with them. Each
// browser serves Cloudflare's script from the checkout journeys' fake, whose token the stack's
// test secret vouches for. A password the rule refuses comes back under the password; the right one
// goes to the code step, where a wrong code is refused under the field and the emailed one makes
// the account; then an email that has an account comes back under the email, with a link to set a
// new password. Each answer keeps the names and the email filled in again, the password empty and
// the focus on the refused field. Each run registers an email of its own.

const PASSWORD = "quiet-lantern-river"

// Each run's browser at an address of its own, as the edge would name it, so Register's limit on
// tries counts no run against another (ADR 0091).
test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

test.beforeEach(async ({ context }) => installTurnstileFake(context))

async function fill(page: Page, email: string, password: string) {
  const main = page.getByRole("main")
  await main.getByLabel("First name").fill("Asha")
  await main.getByLabel("Last name").fill("Sen")
  await main.getByLabel("Email").fill(email)
  await main.getByLabel("Password", { exact: true }).fill(password)
  await main.getByRole("button", { name: "Create account" }).click()
}

/** The refused field holds the focus, is marked invalid, and is described by its sentence. */
async function expectRefusedField(page: Page, label: string, sentence: string) {
  const field = page.getByRole("main").getByLabel(label, { exact: true })
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute("aria-invalid", "true")
  await expect(field).toHaveAccessibleDescription(new RegExp(sentence.replace(/[.?]/g, "\\$&")))
}

test("a refused Register answers under the field, with the form filled in again", async ({
  page,
}) => {
  const email = `Register-${randomUUID().slice(0, 8)}@Example.com`
  const lowered = email.toLowerCase()
  const main = page.getByRole("main")

  await page.goto("/register?next=/bag")
  await fill(page, email, "password1")
  await expect(page).toHaveURL("/register?error=password_common&next=%2Fbag")
  await expectRefusedField(
    page,
    "Password",
    "That password is too common. Choose one that's harder to guess."
  )
  await expect(main.getByLabel("First name")).toHaveValue("Asha")
  await expect(main.getByLabel("Email")).toHaveValue(lowered)
  await expect(main.getByLabel("Password", { exact: true })).toHaveValue("")
  await expectAccessible(page)

  // The right password goes to the code step: a wrong code is refused under the field, and the
  // emailed one makes the account and returns to the page Register was asked for.
  await main.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await main.getByRole("button", { name: "Create account" }).click()
  await expect(page).toHaveURL("/register/confirm")
  await expectPageHeading(page, "Check your email")
  await expect(main.getByText(lowered)).toBeVisible()
  await expect(main.getByText("You can ask for a new code in a minute.")).toBeVisible()
  await expectAccessible(page)
  const code = await codeFor(lowered)
  await main.getByLabel("Code").fill(code === "000000" ? "111111" : "000000")
  await main.getByRole("button", { name: "Confirm email" }).click()
  await expect(page).toHaveURL("/register/confirm?error=code")
  await expectRefusedField(
    page,
    "Code",
    "That code is wrong or has expired. Check the email, or ask for a new code."
  )
  await expectAccessible(page)
  await main.getByLabel("Code").fill(code)
  await main.getByRole("button", { name: "Confirm email" }).click()
  await expectPageHeading(page, /^Your bag/)

  // Signed out, a second Register with that email gets the plain answer under the email.
  await page.goto("/account/details")
  await page
    .getByRole("region", { name: "Sign out" })
    .getByRole("button", { name: "Sign out" })
    .click()
  // Sign out lands on the home first: Register sends a shopper still signed in on (ADR 0133).
  await expect(page).toHaveURL("/")
  await page.goto("/register")
  await fill(page, email, PASSWORD)
  await expect(page).toHaveURL("/register?error=account_exists")
  await expectRefusedField(
    page,
    "Email",
    "There's already an account with this email. Sign in, or set a new password."
  )
  await expect(main.getByLabel("Last name")).toHaveValue("Sen")
  await expect(main.getByLabel("Email")).toHaveValue(lowered)
  await expect(main.getByLabel("Password", { exact: true })).toHaveValue("")
  await expect(main.getByRole("link", { name: "Set a new password" })).toHaveAttribute(
    "href",
    "/forgot-password"
  )
  await expectAccessible(page)

  // On a phone with the text at twice its size, the form and its sentences stay inside the screen.
  await page.setViewportSize({ width: 360, height: 740 })
  await enlargeText(page, 200)
  const form = (await main.locator("form").boundingBox())!
  expect(form.x).toBeGreaterThanOrEqual(0)
  expect(form.x + form.width).toBeLessThanOrEqual(360)
  await expectTextInsideBoxes(page)
})

test("Register says to wait up to an hour once an email has had its ten tries", async ({
  page,
  request,
}) => {
  const email = `wait-${randomUUID().slice(0, 8)}@example.com`
  // Ten tries straight at the backend, each from an address of its own and each refused for its
  // password: the email's bucket counts every one.
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const tried = await request.post(`${BACKEND}/auth/customer/emailpass/register`, {
      headers: { [CLIENT_IP_HEADER]: freshAddress() },
      data: { email, password: "password1" },
    })
    expect(tried.status()).toBe(400)
  }

  await page.goto("/register")
  await fill(page, email, PASSWORD)
  await expect(page).toHaveURL("/register?error=wait")
  const notice = page.getByRole("main").getByRole("alert")
  await expect(notice).toHaveText("That's a lot of tries. Wait up to an hour, then try again.")
  await expect(page.getByRole("main").getByLabel("Password", { exact: true })).toBeFocused()
  await expect(page.getByRole("main").getByLabel("Email")).toHaveValue(email)
  await expectAccessible(page)
})

// The old register.spec.ts's lines for the security check (ADR-318), in a case of the store's own.
test("Register asks Cloudflare for its security check on the first touch of the form, and again after a refusal", async ({
  page,
}) => {
  const cloudflare = recordCloudflare(page)
  const main = page.getByRole("main")
  const token = main.locator('input[name="turnstile_token"]')

  await page.goto("/register")
  // The security check waits for the shopper's first touch of the form.
  await page.waitForLoadState("networkidle")
  expect(cloudflare).toEqual([])
  await expect(main.getByText(/security check/)).toHaveCount(0)
  await main.getByLabel("First name").fill("Asha")
  await expect(
    main.getByRole("status").filter({ hasText: "Security check complete" })
  ).toBeVisible()
  await expect(token).toHaveValue("XXXX.DUMMY.TOKEN.XXXX")
  expect(cloudflare).toHaveLength(1)
  await expectAccessible(page)

  // A refused form comes back without its check, which starts again on the next touch.
  await fill(page, "asha@example.com", "password1")
  await expect(page).toHaveURL("/register?error=password_common")
  await expect(main.getByText(/security check/)).toHaveCount(0)
  await expect(token).toHaveValue("")
  await main.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await expect(token).toHaveValue("XXXX.DUMMY.TOKEN.XXXX")
})
