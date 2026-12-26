import { randomInt, randomUUID } from "node:crypto"

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"

import { expectAccessible, expectNoOverflow, expectPageHeading } from "../browse/checks"
import { installTurnstileFake, recordCloudflare } from "../checkout/fakes"
import { codeFor, newestText, resetLinkFor } from "../inbox"
import { EDGE_IP_HEADER } from "../stack/addresses"

// Signing in with a password, and resetting a forgotten one (04 TMA.3,
// E.4.9, E.4.10; ADR-226, ADR-230). A shopper makes an account through
// Register and signs out at the end of Your details (ADR-324); a wrong
// password gets the one neutral line under the password, with the email
// kept; the right one signs in. Signed in in a
// second browser too, the shopper forgets the password: Forgot, which asks
// Cloudflare for its security check only once the email is typed
// (ADR-318), gives its one answer naming the email, the link read from
// Mailpit lands on the page with its token gone from the address bar after
// the 303, a new password signs this browser in on the account and the
// second browser out, and the link, opened again, says it was used.
// Each browser counts against an address of its own (the edge trusts
// CF-Connecting-IP from the runner), so the account
// rate limits never meet another journey's requests; axe passes at 1280 and
// 360 px, and nothing overflows at 360.
//
// The old file comes whole (ADR 0131), reading the emails from the fake SES
// where it read Mailpit. Its two journeys sign out at the end of Your details
// since lesson 121 (ADR 0136). The store's own journeys below make the same walk,
// the security check's fake in each browser since lesson 120 (ADR 0135): a
// browser's address is the edge's header, as the edge sets it, where the old
// store's was Cloudflare's. A used link says so as it opens (ADR 0196), where
// both journeys met the form and a refusal on Save.

const PASSWORD = "quiet-lantern-river"
const NEW_PASSWORD = "brass-kettle-monsoon"

test.describe.configure({ mode: "serial" })

const email = `password-${randomUUID().slice(0, 8)}@example.com`

const freshAddress = () => `198.${18 + randomInt(2)}.${randomInt(256)}.${randomInt(1, 255)}`

/** A browser of its own, at an address of its own, with the security check's fake. */
async function shopper(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() },
  })
  await installTurnstileFake(context)
  return { context, page: await context.newPage() }
}

async function expectAccessibleAtBothWidths(page: Page) {
  await expectAccessible(page)
  await page.setViewportSize({ width: 360, height: 780 })
  await expectAccessible(page)
  await expectNoOverflow(page)
  await page.setViewportSize({ width: 1280, height: 900 })
}

async function signIn(page: Page, password: string, as = email) {
  const main = page.getByRole("main")
  await main.getByLabel("Email").fill(as.toUpperCase())
  await main.getByLabel("Password", { exact: true }).fill(password)
  await main.getByRole("button", { name: "Sign in" }).click()
}

test("a shopper with a password signs in, and a wrong password gets the one neutral line", async ({
  browser,
}) => {
  const { context, page } = await shopper(browser)
  const main = page.getByRole("main")

  await page.goto("/register")
  await main.getByLabel("First name").fill("Asha")
  await main.getByLabel("Last name").fill("Sen")
  await main.getByLabel("Email").fill(email)
  await main.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await expect(main.locator('input[name="turnstile_token"]')).toHaveValue("XXXX.DUMMY.TOKEN.XXXX")
  await main.getByRole("button", { name: "Create account" }).click()
  await expect(page).toHaveURL("/register/confirm")
  const code = (await newestText(email, "Your code to finish signing up")).match(/\b\d{6}\b/)![0]
  await main.getByLabel("Code").fill(code)
  await main.getByRole("button", { name: "Confirm email" }).click()
  await expect(page).toHaveURL("/account")
  // At 1280 px Sign out is the end of Your details (ADR-324).
  await page
    .getByRole("navigation", { name: "Your account" })
    .getByRole("link", { name: "Your details" })
    .click()
  await expect(page).toHaveURL("/account/details")
  await main
    .getByRole("region", { name: "Sign out" })
    .getByRole("button", { name: "Sign out" })
    .click()
  await expect(page).toHaveURL("/")

  await page.goto("/login")
  await expectPageHeading(page, "Sign in")
  await expect(main.getByLabel("Password", { exact: true })).toHaveAttribute(
    "autocomplete",
    "current-password"
  )
  await expect(main.locator('input[name="turnstile_token"]')).toHaveCount(0)
  await signIn(page, "not-the-password")

  await expect(page).toHaveURL("/login?error=invalid_credentials")
  await expect(
    main.getByText("That email and password don't match. Try again, or set a new password.")
  ).toBeVisible()
  await expect(main.getByLabel("Password", { exact: true })).toHaveAttribute("aria-invalid", "true")
  await expect(main.getByLabel("Email")).toHaveValue(email)
  await expect(main.getByLabel("Password", { exact: true })).toHaveValue("")
  await expectAccessibleAtBothWidths(page)

  await signIn(page, PASSWORD)
  await expect(page).toHaveURL("/account")
  await expectPageHeading(page, "Your orders")
  await expect(page.getByRole("banner").getByRole("link", { name: "Account" })).toBeVisible()
  await context.close()
})

test("a forgotten password: the emailed link, a new password, and every other browser signed out", async ({
  browser,
}) => {
  const other = await shopper(browser)
  await other.page.goto("/login")
  await signIn(other.page, PASSWORD)
  await expect(other.page).toHaveURL("/account")

  const { context, page } = await shopper(browser)
  const cloudflare = recordCloudflare(page)
  const main = page.getByRole("main")
  await page.goto("/login")
  await main.getByRole("link", { name: "Forgot your password?" }).click()
  await expect(page).toHaveURL("/forgot-password")
  await expectPageHeading(page, "Forgot your password?")
  // The security check waits for the shopper's first touch of the form (ADR-318).
  await page.waitForLoadState("networkidle")
  expect(cloudflare).toEqual([])
  await expect(main.getByText(/security check/)).toHaveCount(0)
  // Sign in stays mounted, hidden, after the client navigation.
  await main.getByLabel("Email").filter({ visible: true }).fill(email)
  await expect(main.locator('input[name="turnstile_token"]')).toHaveValue("XXXX.DUMMY.TOKEN.XXXX")
  await expectAccessibleAtBothWidths(page)
  await main.getByRole("button", { name: "Send the link" }).click()

  await expect(page).toHaveURL("/forgot-password?sent=1")
  await expect(main.getByRole("status")).toContainText(
    `If there's an account with ${email}, a link to choose a new password is on its way.`
  )
  await expectAccessibleAtBothWidths(page)

  const link = (await newestText(email, "Your link to set a new password")).match(
    /https?:\/\/\S+\/reset-password\/[A-Za-z0-9_.-]+/
  )![0]
  const token = link.split("/reset-password/")[1]!
  const exchange = await page.request.get(link, { maxRedirects: 0 })
  expect(exchange.status()).toBe(303)
  expect(exchange.headers().location).toBe("/reset-password")
  await page.goto(link)
  await expect(page).toHaveURL("/reset-password")
  expect(page.url()).not.toContain(token)
  await expectPageHeading(page, "Choose a new password")
  await expect(main.getByText(email)).toBeVisible()
  await expect(
    main.getByText("Saving it signs you out on every other phone and computer.")
  ).toBeVisible()
  await expectAccessibleAtBothWidths(page)

  await main.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD)
  await main.getByRole("button", { name: "Save password" }).click()
  await expect(page).toHaveURL("/account")
  await expectPageHeading(page, "Your orders")

  // The second browser still holds its cookie, which the backend now
  // refuses, so its header reads Sign in on any page (ADR-252).
  await other.page.goto("/")
  await expect(other.page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible()
  // The account sends it through /login/ended to Sign in, which says the session ended (ADR 0094).
  await other.page.goto("/account")
  await expect(other.page).toHaveURL(/\/login\?session=ended$/)
  await expectPageHeading(other.page, "Sign in")
  await expect(other.page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible()
  await signIn(other.page, PASSWORD)
  await expect(other.page).toHaveURL("/login?error=invalid_credentials")
  await signIn(other.page, NEW_PASSWORD)
  await expect(other.page).toHaveURL("/account")

  // The used link says so as it opens, with no field to type a new password in (ADR 0196).
  await page.goto(link)
  await expect(page).toHaveURL("/reset-password")
  await expectPageHeading(page, "This link has already been used")
  await expect(page).toHaveTitle(/^This link has already been used/)
  await expect(main.getByLabel("New password", { exact: true })).toHaveCount(0)
  await expect(main.getByRole("link", { name: "Go to your account" })).toHaveAttribute(
    "href",
    "/account"
  )
  await expect(main.getByRole("link", { name: "Send a new link" })).toHaveAttribute(
    "href",
    "/forgot-password"
  )
  await expectAccessibleAtBothWidths(page)
  await other.context.close()
  await context.close()
})

// The store's own journeys (ADR 0131): Show password, a new password the rule refuses, and the line
// Sign in shows once the session ended, which the old journeys don't walk. They register an email
// of their own. Each browser counts against an address of its own, so no journey spends another's
// limits.

const ownEmail = `password-own-${randomUUID().slice(0, 8)}@example.com`

/** A browser of its own, at an address of its own, with the security check's fake (ADR 0135). */
async function browserOf(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() },
  })
  await installTurnstileFake(context)
  return { context, page: await context.newPage() }
}

/** The posts a tab makes to a page from now on. */
function postsTo(page: Page, path: string): string[] {
  const posts: string[] = []
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === path) {
      posts.push(request.url())
    }
  })
  return posts
}

/** Asks Forgot for another link, and reads it once its email has come after the one before. */
async function linkAfter(page: Page, before: string, to = ownEmail): Promise<string> {
  const main = page.getByRole("main")
  await page.goto("/forgot-password")
  await main.getByLabel("Email").fill(to)
  await expect(main.locator('input[name="turnstile_token"]')).toHaveValue("XXXX.DUMMY.TOKEN.XXXX")
  await main.getByRole("button", { name: "Send the link" }).click()
  await expect(page).toHaveURL("/forgot-password?sent=1")
  await expect.poll(() => resetLinkFor(to)).not.toBe(before)
  return resetLinkFor(to)
}

test("a shopper registers through the emailed code, and Sign in shows the password and answers a wrong one in the one neutral line", async ({
  browser,
}) => {
  const { context, page } = await browserOf(browser)
  const main = page.getByRole("main")

  await page.goto("/register")
  await main.getByLabel("First name").fill("Asha")
  await main.getByLabel("Last name").fill("Sen")
  await main.getByLabel("Email").fill(ownEmail)
  await main.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await main.getByRole("button", { name: "Create account" }).click()
  await expect(page).toHaveURL("/register/confirm")
  await main.getByLabel("Code").fill(await codeFor(ownEmail))
  await main.getByRole("button", { name: "Confirm email" }).click()
  await expect(page).toHaveURL("/account")
  await page.goto("/account/details")
  await main
    .getByRole("region", { name: "Sign out" })
    .getByRole("button", { name: "Sign out" })
    .click()
  await expect(page).toHaveURL("/")

  await page.goto("/login")
  await expectPageHeading(page, "Sign in")
  const field = main.getByLabel("Password", { exact: true })
  await expect(field).toHaveAttribute("autocomplete", "current-password")
  await field.fill("not-the-password")
  // Show password shows what was typed, and hides it again.
  const show = main.getByRole("button", { name: "Show password" })
  await expect(show).toHaveAttribute("aria-pressed", "false")
  await show.click()
  await expect(field).toHaveAttribute("type", "text")
  await expect(show).toHaveAttribute("aria-pressed", "true")
  await show.click()
  await expect(field).toHaveAttribute("type", "password")
  await main.getByLabel("Email").fill(ownEmail.toUpperCase())
  await main.getByRole("button", { name: "Sign in" }).click()

  await expect(page).toHaveURL("/login?error=invalid_credentials")
  await expect(
    main.getByText("That email and password don't match. Try again, or set a new password.")
  ).toBeVisible()
  await expect(main.getByLabel("Email")).toHaveValue(ownEmail)
  await expectAccessibleAtBothWidths(page)
  await signIn(page, PASSWORD, ownEmail)
  await expect(page).toHaveURL("/account")
  await context.close()
})

test("a forgotten password: the emailed link, a new password signed in here, and the other browser signed out", async ({
  browser,
}) => {
  const other = await browserOf(browser)
  await other.page.goto("/login")
  await signIn(other.page, PASSWORD, ownEmail)
  await expect(other.page).toHaveURL("/account")

  const { context, page } = await browserOf(browser)
  const main = page.getByRole("main")
  await page.goto("/login")
  await main.getByRole("link", { name: "Forgot your password?" }).click()
  await expect(page).toHaveURL("/forgot-password")
  await expectPageHeading(page, "Forgot your password?")
  // Sign in stays mounted, hidden, after the client navigation.
  await main.getByLabel("Email").filter({ visible: true }).fill(ownEmail)
  await expectAccessibleAtBothWidths(page)
  // A double click asks once: a second email's link would replace the first one's (ADR 0196).
  const asked = postsTo(page, "/forgot-password")
  await main.getByRole("button", { name: "Send the link" }).dblclick()

  await expect(page).toHaveURL("/forgot-password?sent=1")
  await page.waitForLoadState("networkidle")
  expect(asked).toHaveLength(1)
  await expect(main.getByRole("status")).toContainText(
    `If there's an account with ${ownEmail}, a link to choose a new password is on its way.`
  )
  await expectAccessibleAtBothWidths(page)

  const link = await resetLinkFor(ownEmail)
  const token = link.split("/reset-password/")[1]!
  const exchange = await page.request.get(link, { maxRedirects: 0 })
  expect(exchange.status()).toBe(303)
  expect(exchange.headers().location).toBe("/reset-password")
  await page.goto(link)
  await expect(page).toHaveURL("/reset-password")
  expect(page.url()).not.toContain(token)
  await expectPageHeading(page, "Choose a new password")
  await expect(main.getByText(ownEmail)).toBeVisible()
  await expect(
    main.getByText("Saving it signs you out on every other phone and computer.")
  ).toBeVisible()
  await expectAccessibleAtBothWidths(page)
  // The same link opened on a phone too: opening it spends nothing.
  const phone = await browserOf(browser)
  await phone.page.goto(link)
  await expectPageHeading(phone.page, "Choose a new password")

  // A password the rule refuses comes back under the field, and the link still works. The page
  // before the refusal stays mounted, hidden, so the field is the visible one.
  const newPassword = main.getByLabel("New password", { exact: true }).filter({ visible: true })
  await newPassword.fill("password1")
  await main.getByRole("button", { name: "Save password" }).click()
  await expect(page).toHaveURL("/reset-password?error=password_common")
  await expect(newPassword).toBeFocused()
  await expect(newPassword).toHaveAttribute("aria-invalid", "true")

  await newPassword.fill(NEW_PASSWORD)
  await main.getByRole("button", { name: "Save password" }).filter({ visible: true }).click()
  await expect(page).toHaveURL("/account")
  await expectPageHeading(page, "Your orders")

  // The other browser still holds its cookie, which the backend now refuses: the account sends
  // it through /login/ended to Sign in, which says the session ended (ADR 0094).
  await other.page.goto("/account")
  await expect(other.page).toHaveURL(/\/login\?/)
  await expectPageHeading(other.page, "Sign in")
  await expect(other.page.getByText("You've been signed out.")).toBeVisible()
  await signIn(other.page, PASSWORD, ownEmail)
  await expect(other.page).toHaveURL(/\/login\?error=invalid_credentials/)
  await signIn(other.page, NEW_PASSWORD, ownEmail)
  await expect(other.page).toHaveURL("/account")

  // The phone still shows the form it opened before the save. Save is refused, and the page says why,
  // then and each time it is drawn (ADR 0196).
  const onPhone = phone.page.getByRole("main")
  await onPhone.getByLabel("New password", { exact: true }).fill(`${NEW_PASSWORD}-again`)
  await onPhone.getByRole("button", { name: "Save password" }).click()
  for (const again of [() => phone.page.reload(), () => phone.page.goto(link)]) {
    await expect(phone.page).toHaveURL("/reset-password")
    await expectPageHeading(phone.page, "This link has already been used")
    await expect(onPhone.getByLabel("New password", { exact: true })).toHaveCount(0)
    await expect(onPhone.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login")
    await again()
  }
  await expectAccessibleAtBothWidths(phone.page)

  // A newer link replaces one that nobody saved through: the page points at the latest email.
  const older = await linkAfter(phone.page, link)
  const newer = await linkAfter(phone.page, older)
  await phone.page.goto(older)
  await expectPageHeading(phone.page, "This link has been replaced")
  await expect(onPhone.getByRole("link")).toHaveText(["Send a new link"])
  await expectAccessibleAtBothWidths(phone.page)
  await phone.page.goto(newer)
  await expectPageHeading(phone.page, "Choose a new password")

  await phone.context.close()
  await other.context.close()
  await context.close()
})

// ADR 0196: Save went by the link opened last, whichever form it was pressed in, and pressed twice it
// ended on the used link's page.
test("two people's links in one browser: each form saves for its own person, and a double click saves once", async ({
  browser,
}) => {
  const { context, page } = await browserOf(browser)
  const first = await linkAfter(page, await resetLinkFor(email), email)
  const second = await linkAfter(page, await resetLinkFor(ownEmail))
  const other = await context.newPage()
  const dead = await context.newPage()
  await page.goto(first)
  await other.goto(second)
  await dead.goto("/reset-password/not-a-link")
  await expectPageHeading(dead, "This link has expired")

  for (const [tab, person] of [
    [page, email],
    [other, ownEmail],
  ] as const) {
    const main = tab.getByRole("main")
    const saves = postsTo(tab, "/reset-password")
    await expect(main.getByText(person)).toBeVisible()
    await main.getByLabel("New password", { exact: true }).fill("copper-lamp-winter")
    await main.getByRole("button", { name: "Save password" }).dblclick()
    await expect(tab).toHaveURL("/account")
    await expectPageHeading(tab, "Your orders")
    await tab.waitForLoadState("networkidle")
    await expect(tab).toHaveURL("/account")
    expect(saves).toHaveLength(1)
    // Signed in as the person whose form it was.
    await tab.goto("/account/details")
    await expect(main.getByRole("region", { name: "Email" }).getByText(person)).toBeVisible()
  }
  await context.close()
})
