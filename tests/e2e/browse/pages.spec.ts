import { expect, test, type Page } from "@playwright/test"

import { expectAccessible, expectNoOverflow } from "../checks"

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

test("a shopper finds a piece from the home page", async ({ page }) => {
  await page.goto("/")
  await expectPage(page, "ArtisanKatha")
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
  await page.getByLabel("First name").fill("Asha")
  await page.getByLabel("Last name").fill("Rao")
  // The database is empty at each run, and each width registers its own shopper.
  await page.getByLabel("Email").fill(`asha-${testInfo.project.name}@example.com`)
  await page.getByLabel("Password").fill("a long test password")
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

  await page.getByLabel("Mobile number").fill("98765 43210")
  await page.getByLabel("First name").fill("Asha")
  await page.getByLabel("Last name").fill("Rao")
  await page.getByLabel("PIN code").fill("700019")
  await page.getByLabel("City or district").fill("Kolkata")
  await page.getByLabel("State").selectOption("West Bengal")
  await page.getByLabel("House, flat or building").fill("Flat 4B")
  await page.getByLabel("Street, area or locality").fill("12 Lake Road")
  // Your .env's Razorpay test keys add "Pay online" on your Mac, and GitHub has cash only.
  await page.getByRole("radio", { name: /^Cash on delivery/ }).check()
  await page.getByRole("button", { name: "Place order" }).click()
  await expectPage(page, /^Order \d+$/)
  // The order took the bag's pieces, so the header counts none.
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Bag", exact: true })
  ).toBeVisible()
})

// From the old repo's tests/e2e/browse/shell.spec.ts, which comes whole with the menu's account row.
test("the skip link is the first focusable element and reaches the content", async ({ page }) => {
  await page.goto("/")
  await page.keyboard.press("Tab")
  const skip = page.getByRole("link", { name: "Skip to content" })
  await expect(skip).toBeFocused()
  await expect(skip).toBeVisible()
  await skip.press("Enter")
  await expect(page).toHaveURL(/#content$/)
})

// After the old shell.spec.ts's menu check: below 1,024 px the menu opens over the page, keeps the
// focus inside, closes on Escape and gives the focus back to its button, and a row leads to its
// page and closes the menu.
test("below 1,024 px the menu leads to the shop and gives the focus back", async ({
  page,
  isMobile,
}) => {
  await page.goto("/")
  const open = page.getByRole("banner").getByRole("button", { name: "Open menu" })
  if (!isMobile) {
    // A laptop has no menu. A tablet's 768 px has one.
    await expect(open).toBeHidden()
    await page.setViewportSize({ width: 768, height: 1024 })
  }
  await open.click()
  const menu = page.getByRole("dialog", { name: "Menu" })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole("link", { name: "artisankatha, home" })).toBeVisible()
  const rows = menu.getByRole("navigation", { name: "Menu" }).getByRole("link")
  await expect(rows).toHaveText(["New in"])
  await expect(rows.first()).toHaveAttribute("href", "/shop")
  await expectAccessible(page)
  // Past the last row, Base UI's guard sends the focus back to the first, a moment after the press.
  for (let press = 0; press < 4; press++) {
    await page.keyboard.press("Tab")
    await expect
      .poll(() => menu.evaluate((dialog) => dialog.contains(document.activeElement)))
      .toBe(true)
  }
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
  await expect(open).toBeFocused()

  await open.click()
  await menu.getByRole("link", { name: "New in" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("All pieces")
  await expect(menu).toBeHidden()
})
