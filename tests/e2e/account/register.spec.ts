import { randomUUID } from "node:crypto"

import { expect, test, type Page } from "@playwright/test"

import {
  enlargeText,
  expectAccessible,
  expectPageHeading,
  expectTextInsideBoxes,
} from "../browse/checks"
import { BACKEND, CLIENT_IP_HEADER, freshAddress } from "../stack/addresses"

// Register's refusals by field (ADR 0088) and its limit on tries (ADR 0091), the store's own
// cases: the old register.spec.ts reads the emailed code, the security check and Google, and comes
// with the code in round 3. A password the rule refuses comes back under the password, then an
// email that has an account under the email, each with the names and the email filled in again,
// the password empty and the focus on the refused field. Each run registers an email of its own.

const PASSWORD = "quiet-lantern-river"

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

  // The account is made at once, and Register returns to the page it was asked for.
  await main.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await main.getByRole("button", { name: "Create account" }).click()
  await expectPageHeading(page, /^Your bag/)

  // Signed out, a second Register with that email gets the plain answer under the email.
  await page.goto("/account")
  await page.getByRole("button", { name: "Sign out" }).click()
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
  await expectAccessible(page)

  // On a phone with the text at twice its size, the form and its sentences stay inside the screen.
  // The header is wider than that screen at this size, an older Issue, so the form's box is read.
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
