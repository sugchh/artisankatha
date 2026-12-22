import { expect, test } from "@playwright/test"

import { expectPageHeading } from "../browse/checks"
import { signInCiShopper } from "../ci-shopper"
import { expectLoader, pressToLoader, watchPrefetches } from "../loader"

// The loader on the pages of a signed-in shopper (ADR 0159), the store's own cases beside
// browse/loading.spec.ts.

test("a move inside the account shows the loader until the page is ready", async ({ page }) => {
  await signInCiShopper(page.context())
  const prefetches = watchPrefetches(page)
  await page.goto("/account")
  await expectPageHeading(page, "Your orders")
  const nav = page.getByRole("navigation", { name: "Your account" })
  await pressToLoader(page, nav.getByRole("link", { name: "Addresses" }), prefetches)
  await expectPageHeading(page, "Addresses")
})

test("the checkout's loader has the checkout's own header, and no footer", async ({
  browser,
  baseURL,
  viewport,
}) => {
  const context = await browser.newContext({ baseURL, viewport, javaScriptEnabled: false })
  await signInCiShopper(context)
  const page = await context.newPage()
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto("/checkout")
    await expectLoader(page)
    await expect(page.getByRole("contentinfo")).toBeHidden()
    await expect(page.getByRole("banner").getByRole("search")).toBeHidden()
  }
  await context.close()
})
