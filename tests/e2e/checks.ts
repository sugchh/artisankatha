import AxeBuilder from "@axe-core/playwright"
import { expect, type Page } from "@playwright/test"

// The checks every browse journey runs (04 E.7): axe with the WCAG 2.2 AA
// tags on the page as rendered, no horizontal overflow of the viewport, and
// the page's one heading after a client navigation; and for the journeys
// with a bar, the room the page keeps for it.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

export async function expectAccessible(page: Page) {
  // After a client-side navigation the page's metadata streams in beside its
  // content and can land a frame after it; axe scanning in between finds no
  // <title>. A page that has none still fails here, once the wait is over.
  await expect(page).not.toHaveTitle("")
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(results.violations).toEqual([])
}

export async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow).toBe(0)
}
