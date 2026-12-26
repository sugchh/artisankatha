import { randomUUID } from "node:crypto"

import {
  expect,
  request as newRequest,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test"

import { adminApi } from "../admin-api"
import {
  expectAccessible,
  expectFormButton,
  expectNoOverflow,
  expectPageHeading,
} from "../browse/checks"
import { installTurnstileFake } from "../checkout/fakes"
import { registerCiShopper, signInCiShopper } from "../ci-shopper"
import { codeFor, newestText } from "../inbox"
import { BACKEND, EDGE_IP_HEADER, freshAddress } from "../stack/addresses"
import { googleCode, playGoogle } from "./google"

// Details (04 TMA.5, E.4.9; ADR-226). A new shopper signed in with Google
// reaches Your details from the account nav, finds the name Google gave and
// the email read-only with its line, Google connected and no Password row,
// changes the name and adds a mobile number, which stay after a reload, the
// header's initial following the new first name (ADR-252), has
// a number that is no mobile refused under its field, and empties the last
// name and the number, which Medusa clears. A shopper who
// registered with a password finds Google not used yet and a Password row,
// whose Change password asks first, with the security check, and then sends
// Medusa's reset link to the account's own email, read from Mailpit. Another
// connects Google from the page (ADR-325) through the route that plays
// Google's: a Google account with another email changes nothing, the session
// kept and no customer made, and the page says which Google account to use;
// the account's own then joins it, and the row reads Connected. Each
// browser counts against an address of its own; axe passes at 1280 and 360
// px, and nothing overflows at 360.
//
// The old file comes whole (ADR 0136), on this stack: each browser's address is the edge's header,
// as the edge sets it, where the old store's was Cloudflare's; the emails are read from the fake SES
// (tests/inbox.ts) where it read Mailpit; the backend's address is the stack's; and the Google
// sign-in cookie is ak_google, where the old store's was ak_google_state. The header's account link
// is found by its exact name, as this repo's other journeys find it.

const PASSWORD = "quiet-lantern-river"

test.describe.configure({ mode: "serial" })

/** A browser of its own, at an address of its own, with the security check's fake. */
async function shopper(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() },
  })
  await installTurnstileFake(context)
  return { context, page: await context.newPage() }
}

/** A cookie's value in the browser, or undefined without one. */
const cookieValue = async (context: BrowserContext, name: string) =>
  (await context.cookies()).find((cookie) => cookie.name === name && cookie.value !== "")?.value

/** A field by its label among the visible ones: Next keeps a page left earlier mounted, hidden. */
const field = (page: Page, label: string) =>
  page.getByRole("main").getByLabel(label).filter({ visible: true })

/** Registers an account with a password and its emailed code, and lands on its orders page. */
async function register(page: Page, email: string) {
  const main = page.getByRole("main")
  await page.goto("/register")
  await field(page, "First name").fill("Asha")
  await field(page, "Last name").fill("Sen")
  await field(page, "Email").fill(email)
  await main.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await expect(main.locator('input[name="turnstile_token"]')).toHaveValue("XXXX.DUMMY.TOKEN.XXXX")
  await main.getByRole("button", { name: "Create account" }).click()
  await expect(page).toHaveURL("/register/confirm")
  await main.getByLabel("Code").fill(await codeFor(email))
  await main.getByRole("button", { name: "Confirm email" }).click()
  await expect(page).toHaveURL("/account")
}

async function expectAccessibleAtBothWidths(page: Page) {
  await expectAccessible(page)
  await page.setViewportSize({ width: 360, height: 780 })
  await expectAccessible(page)
  await expectNoOverflow(page)
  await page.setViewportSize({ width: 1280, height: 900 })
}

test("a Google account changes its name and mobile number, keeps its email, and has no Password row", async ({
  browser,
}) => {
  const { context, page } = await shopper(browser)
  const main = page.getByRole("main")
  await playGoogle(context, googleCode())
  await page.goto("/login")
  await page.getByRole("link", { name: "Continue with Google" }).click()
  await expect(page).toHaveURL("/account")

  await page
    .getByRole("navigation", { name: "Your account" })
    .getByRole("link", { name: "Your details" })
    .click()
  await expect(page).toHaveURL("/account/details")
  await expectPageHeading(page, "Your details")
  await expect(field(page, "First name")).toHaveValue("Asha")
  await expect(field(page, "Last name")).toHaveValue("Sen")
  await expect(field(page, "Mobile number")).toHaveValue("")
  const account = page.getByRole("banner").getByRole("link", { name: "Account", exact: true })
  await expect(account).toHaveText("A", { useInnerText: true })
  // The email is shown as text, with no field to type into.
  await expect(page.getByRole("textbox", { name: "Email on the account" })).toHaveCount(0)
  await expect(
    main.getByRole("definition").filter({ hasText: /^shopper-.+@example\.com$/ })
  ).toBeVisible()
  await expect(
    main.getByText("Order emails and password links go here. You can't change this email.")
  ).toBeVisible()
  await expect(main.getByText("Connected")).toBeVisible()
  await expect(main.getByText("Password", { exact: true })).toHaveCount(0)
  await expect(main.getByRole("link", { name: "Change password" })).toHaveCount(0)
  await expect(main.getByRole("heading", { name: "Your data" })).toBeVisible()
  await expectAccessibleAtBothWidths(page)
  await expectFormButton(page, main.getByRole("button", { name: "Save changes" }))

  await field(page, "First name").fill("Priya")
  await field(page, "Mobile number").fill("98300 12345")
  await main.getByRole("button", { name: "Save changes" }).click()
  await expect(page).toHaveURL("/account/details?details=saved")
  await expect(main.getByText("Your details are saved.")).toBeVisible()
  await expect(account).toHaveText("P", { useInnerText: true })
  await page.reload()
  await expect(field(page, "First name")).toHaveValue("Priya")
  await expect(field(page, "Mobile number")).toHaveValue("9830012345")

  await field(page, "Mobile number").fill("12345")
  await main.getByRole("button", { name: "Save changes" }).click()
  await expect(page).toHaveURL("/account/details?details=phone")
  await expect(field(page, "Mobile number")).toHaveAttribute("aria-invalid", "true")
  await expect(main.getByText("Enter a 10-digit mobile number.")).toBeVisible()
  await expect(field(page, "Mobile number")).toHaveValue("9830012345")

  // The last name and the number are optional: emptied, Medusa clears them.
  await field(page, "Last name").fill("")
  await field(page, "Mobile number").fill("")
  await main.getByRole("button", { name: "Save changes" }).click()
  await expect(page).toHaveURL("/account/details?details=saved")
  await page.reload()
  await expect(field(page, "Last name")).toHaveValue("")
  await expect(field(page, "Mobile number")).toHaveValue("")
  await context.close()
})

test("a password account's Change password asks first, then sends the reset link to its own email", async ({
  browser,
}) => {
  const { context, page } = await shopper(browser)
  const main = page.getByRole("main")
  const email = `details-${randomUUID().slice(0, 8)}@example.com`
  await register(page, email)

  await page.goto("/account/details")
  await expectPageHeading(page, "Your details")
  await expect(main.getByRole("link", { name: "Connect Google" })).toHaveAccessibleDescription(
    `Not used yet. Connect the Google account for ${email}.`
  )
  await expect(main.getByText("Password", { exact: true })).toBeVisible()
  // Nothing asks Cloudflare until Change password does.
  await expect(main.locator('input[name="turnstile_token"]')).toHaveCount(0)

  // A ringed link reads as the button it is drawn as, with no link underline (05 §7.1).
  const changePassword = main.getByRole("link", { name: "Change password" })
  await expect(changePassword).toHaveCSS("text-decoration-line", "none")
  await changePassword.click()
  await expect(page).toHaveURL("/account/details?password=change")
  await expect(main.getByText(`The link goes to ${email}.`)).toBeVisible()
  await expect(main.locator('input[name="turnstile_token"]')).toHaveValue("XXXX.DUMMY.TOKEN.XXXX")
  await expectAccessibleAtBothWidths(page)
  await expectFormButton(page, main.getByRole("button", { name: "Send the link" }))
  await main.getByRole("button", { name: "Send the link" }).click()

  await expect(page).toHaveURL("/account/details?password=sent")
  await expect(main.getByText(/A link to choose a new password is on its way to/)).toBeVisible()
  expect(await newestText(email, "Your link to set a new password")).toMatch(
    /\/reset-password\/\S+/
  )
  await context.close()
})

test("a password account connects Google from Your details: another Google account changes nothing, its own joins", async ({
  browser,
}) => {
  const { context, page } = await shopper(browser)
  const main = page.getByRole("main")
  const email = `connect-${randomUUID().slice(0, 8)}@example.com`
  const other = `other-${randomUUID().slice(0, 8)}@example.com`
  await register(page, email)
  const session = await cookieValue(context, "ak_jwt")
  expect(session).toBeDefined()

  await page.goto("/account/details")
  const connect = main.getByRole("link", { name: "Connect Google" })
  await expect(connect).toHaveAccessibleDescription(
    `Not used yet. Connect the Google account for ${email}.`
  )
  await expect(main.getByText("Connected")).toHaveCount(0)

  // A Google account with another email: the session stays, no customer is made, and the page says which to use.
  await playGoogle(context, googleCode(other))
  await connect.click()
  await expect(page).toHaveURL("/account/details?google=other_email")
  await expect(main.getByRole("alert")).toHaveText(
    `That Google account has another email. Connect the Google account for ${email}.`
  )
  expect(await cookieValue(context, "ak_jwt")).toBe(session)
  expect(await cookieValue(context, "ak_google")).toBeUndefined()
  await expect(main.getByRole("definition").filter({ hasText: email })).toBeVisible()
  const backend = await newRequest.newContext({ baseURL: BACKEND })
  const api = await adminApi(backend)
  expect(
    await api.get(`/admin/customers?email=${encodeURIComponent(other)}&fields=id`)
  ).toMatchObject({ customers: [] })
  await backend.dispose()
  await expectAccessibleAtBothWidths(page)

  // The account's own Google account joins it.
  await playGoogle(context, googleCode(email))
  await connect.click()
  await expect(page).toHaveURL("/account/details")
  await expect(main.getByText(`Signs you in as ${email}.`)).toBeVisible()
  await expect(main.getByText("Connected")).toBeVisible()
  await expect(connect).toHaveCount(0)
  await expect(main.getByRole("alert")).toHaveCount(0)
  expect(await cookieValue(context, "ak_jwt")).toBe(session)
  await expectAccessibleAtBothWidths(page)
  await context.close()
})

// The store's own case (ADR 0095): Next.js keeps a page that was left, with its form.
test("Your details has the shopper who signed in last, and nothing of the one who signed out there", async ({
  browser,
}) => {
  const { context, page } = await shopper(browser)
  const main = page.getByRole("main")
  await signInCiShopper(context)
  const next = await registerCiShopper(context.request)
  const openDetails = async () => {
    const nav = page.getByRole("navigation", { name: "Your account" }).filter({ visible: true })
    await nav.getByRole("link", { name: "Your details" }).click()
    await expectPageHeading(page, "Your details")
  }

  await page.goto("/account")
  await openDetails()
  await field(page, "First name").fill("Priya")
  await field(page, "Mobile number").fill("98300 12345")
  await main.getByRole("button", { name: "Save changes" }).click()
  await expect(main.getByText("Your details are saved.")).toBeVisible()
  await field(page, "Last name").fill("Sen")
  await main.getByRole("button", { name: "Sign out" }).filter({ visible: true }).click()
  await expect(page).toHaveURL("/")

  await page.getByRole("banner").getByRole("link", { name: "Sign in", exact: true }).click()
  await expectPageHeading(page, "Sign in")
  await field(page, "Email").fill(next.email)
  await main.getByLabel("Password", { exact: true }).fill(next.password)
  await main.getByRole("button", { name: "Sign in" }).click()
  await expectPageHeading(page, "Your orders")
  await openDetails()
  await expect(main.getByText("You're signed in as")).toContainText(next.email)
  await expect(field(page, "First name")).toHaveValue("Test")
  await expect(field(page, "Last name")).toHaveValue("Shopper")
  await expect(field(page, "Mobile number")).toHaveValue("")
  await context.close()
})
