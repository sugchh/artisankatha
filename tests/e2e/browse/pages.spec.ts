import { expect, test, type Page } from "@playwright/test"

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

// A page's headers leave before it reads the request, so a missing piece answers 200 and the
// browser itself goes to Sign in (ADR 0048). These two say what the shopper sees all the same.
test("a piece the stall doesn't have shows the not-found page, kept out of search", async ({
  page,
}) => {
  await page.goto("/products/no-such-piece")
  await expectPage(page, "This page has wandered off")
  const robots = await page
    .locator('meta[name="robots"]')
    .evaluateAll((tags) => tags.map((tag) => tag.getAttribute("content")))
  expect(robots).not.toEqual([])
  expect(robots.filter((content) => !content?.includes("noindex"))).toEqual([])
})

test("a shopper who isn't signed in and opens the checkout lands on Sign in", async ({ page }) => {
  await page.goto("/checkout")
  await expect(page).toHaveURL(/\/login$/)
  await expectPage(page, "Sign in")
})

test("a shopper finds a piece from the home page", async ({ page }) => {
  await page.goto("/")
  await expectPage(page, "Stitched, cast, woven and painted")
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
  await page.goto("/bag")
  await expectPage(page, "Your bag is empty")
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click()
  await expectPage(page, "Sign in")
  await page.getByRole("link", { name: "Create an account" }).click()
  await expectPage(page, "Create an account")
  await field(page, "First name").fill("Asha")
  await field(page, "Last name").fill("Rao")
  // The database is empty at each run, and each width registers its own shopper.
  await field(page, "Email").fill(`asha-${testInfo.project.name}@example.com`)
  await field(page, "Password").fill("a long test password")
  await page.getByRole("button", { name: "Create account" }).click()
  await expectPage(page, "Your account")
  // Signed in, the header shows the first name's initial where Sign in stood.
  const account = page.getByRole("banner").getByRole("link", { name: "Account", exact: true })
  await expect(account).toHaveText("A", { useInnerText: true })

  await page.goto("/products/bird-motif-lidded-basket")
  await expectPage(page, "Bird Motif Lidded Basket")
  await page.getByRole("button", { name: "Add to bag" }).click()
  // The header counts the piece once the action has drawn the page again.
  await page.getByRole("banner").getByRole("link", { name: "Bag, 1 piece" }).click()
  await expectPage(page, "Your bag")
  await page.getByRole("link", { name: "Check out" }).click()
  await expectPage(page, "Check out")

  await field(page, "Mobile number").fill("98765 43210")
  await field(page, "First name").fill("Asha")
  await field(page, "Last name").fill("Rao")
  await field(page, "PIN code").fill("700019")
  await field(page, "City or district").fill("Kolkata")
  await field(page, "State").selectOption("West Bengal")
  await field(page, "House, flat or building").fill("Flat 4B")
  await field(page, "Street, area or locality").fill("12 Lake Road")
  // Your .env's Razorpay test keys add "Pay online" on your Mac, and GitHub has cash only.
  await page.getByRole("radio", { name: /^Cash on delivery/ }).check()
  await page.getByRole("button", { name: "Place order" }).click()
  await expectPage(page, /^Order \d+$/)
  // The order took the bag's pieces, so the header counts none.
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Bag", exact: true })
  ).toBeVisible()
})
