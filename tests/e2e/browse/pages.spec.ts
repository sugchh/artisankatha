import { expect, test, type Page } from "@playwright/test"

import { installTurnstileFake } from "../checkout/fakes"
import { freshMobile } from "../ci-shopper"
import { codeFor } from "../inbox"
import { expectAccessible, expectNoOverflow } from "./checks"

/**
 * The field with this label on the page the shopper sees. With Cache Components, Next.js keeps a
 * page the shopper left in the document, hidden, with its own fields (ADR 0048).
 */
function field(page: Page, label: string) {
  return page.getByLabel(label).filter({ visible: true })
}

/** A page as a shopper meets it: one heading, nothing wider than the screen, nothing for axe. */
async function expectPage(page: Page, heading: string | RegExp) {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading)
  await expectNoOverflow(page)
  await expectAccessible(page)
}

test("an address that leads nowhere shows the not-found page", async ({ page }) => {
  const response = await page.goto("/no-such-page")
  expect(response?.status()).toBe(404)
  await expectPage(page, "This page has wandered off")
})

// A page's headers leave before it reads the request, so a missing piece answers 200 (product.spec.ts
// says what the shopper sees) and the browser itself goes to Sign in (ADR 0048).
test("a shopper who isn't signed in and opens the checkout lands on Sign in", async ({ page }) => {
  await page.goto("/checkout")
  await expect(page).toHaveURL("/login?next=%2Fcheckout")
  await expectPage(page, "Sign in to check out")
})

test("a shopper finds a piece from the home page", async ({ page }) => {
  await page.goto("/")
  // The plate heads the home with the seed's newest batch, dated from the day the seed ran.
  await expectPage(page, /^Kantha, unpacked on \d{1,2}\s\p{L}+$/u)
  await page.getByRole("link", { name: "See everything new" }).click()
  await expectPage(page, "All pieces")
  // Next.js's image optimizer fetches only from the address that next.config.ts allows (Issue 81).
  const card = page.getByRole("article").filter({ hasText: "Sky Blue Floral Diary" })
  const photo = card.locator("img")
  await photo.scrollIntoViewIfNeeded()
  await expect(photo).toHaveJSProperty("complete", true)
  expect(await photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await card.getByRole("link").click()
  await expectPage(page, "Sky Blue Floral Diary")
})

test("a shopper registers, fills the bag and pays in cash", async ({ page }, testInfo) => {
  // Register and cash on delivery run the security check, played by its fake, which Create account
  // and Place order wait for (ADR 0135).
  await installTurnstileFake(page.context())
  await page.goto("/bag")
  await expectPage(page, "Your bag is empty")
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click()
  await expectPage(page, "Sign in")
  await page.getByRole("link", { name: "Create an account" }).click()
  await expectPage(page, "Create an account")
  await field(page, "First name").fill("Asha")
  await field(page, "Last name").fill("Rao")
  // The database is empty at each run, and each width registers its own shopper.
  const email = `asha-${testInfo.project.name}@example.com`
  await field(page, "Email").fill(email)
  // Exactly: the field's Show password button is named for the password too (ADR 0132).
  await page
    .getByLabel("Password", { exact: true })
    .filter({ visible: true })
    .fill("a long test password")
  await page.getByRole("button", { name: "Create account" }).click()
  // The code emailed to the address makes the account (ADR 0130).
  await expectPage(page, "Check your email")
  await field(page, "Code").fill(await codeFor(email))
  await page.getByRole("button", { name: "Confirm email" }).click()
  await expectPage(page, "Your orders")
  // Signed in, the header shows the first name's initial where Sign in stood.
  const account = page.getByRole("banner").getByRole("link", { name: "Account", exact: true })
  await expect(account).toHaveText("A", { useInnerText: true })

  // A basket no other journey reads: its order holds one at each width, and the bag journey sets
  // the bird basket's stock, so the two never meet (ADR 0077).
  await page.goto("/products/pink-pattern-keepsake-basket")
  await expectPage(page, "Pink Pattern Keepsake Basket")
  await page.getByRole("button", { name: "Add to bag", exact: true }).click()
  // The drawer confirms the add, and its View bag opens the bag.
  const drawer = page.getByRole("dialog", { name: "Added to your bag" })
  await drawer.getByRole("link", { name: "View bag" }).click()
  await expectPage(page, "Your bag")
  // The drawer closed as its link navigated. Next.js keeps the piece's page in the document, hidden,
  // and a drawer left open there would hold the focus and hide the next pages from a screen reader.
  // Base UI marks an open dialog with data-open.
  await expect(page.locator('[role="dialog"][data-open]')).toHaveCount(0)
  await page.getByRole("link", { name: "Checkout" }).click()
  await expectPage(page, "Check out")
  // Checkout is a page load of its own (ADR 0151): the form's scripts come with it.
  await page.waitForLoadState("load")

  await field(page, "Mobile number").fill(freshMobile())
  await field(page, "First name").fill("Asha")
  await field(page, "Last name").fill("Rao")
  // A PIN code the fake Shiprocket serves with cash on delivery, which waits for its answer.
  await field(page, "PIN code").fill("700029")
  await field(page, "City or district").fill("Kolkata")
  await field(page, "State").selectOption("West Bengal")
  await field(page, "House, flat or building").fill("Flat 4B")
  await field(page, "Street, area or locality").fill("12 Lake Road")
  await field(page, "Landmark").fill("Opposite the lake")
  // The fake Razorpay adds "Pay online" (ADR 0118), which comes first, so the case chooses cash.
  await page.getByRole("radio", { name: /^Cash on delivery/ }).check()
  await page.getByRole("button", { name: "Place order" }).click()
  await expectPage(page, /^Order AK-\d+$/)
  // The address keeps the landmark, and the order's page shows it under the street.
  await expect(page.getByRole("main").getByText("Opposite the lake")).toBeVisible()
  // The order took the bag's pieces, so the header counts none.
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Bag", exact: true })
  ).toBeVisible()
})
