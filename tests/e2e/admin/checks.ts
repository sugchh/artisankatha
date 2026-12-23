import { expect, type Page } from "@playwright/test"

import { axeViolations } from "../browse/checks"

// The checks of a page of the store's own in Admin, which stands inside the dashboard's frame: the
// bar at the top and the menu at the side, which are Medusa's.

/**
 * axe with the WCAG 2.2 AA tags on the whole page, any dialog over it included. It finds nothing but
 * one fault of the dashboard's frame, on every page of Admin: Medusa 2.23.1 gives the icon buttons
 * of its bar and of its settings' menu no name. That one rule, on a button that stands in the frame,
 * is left out.
 */
export async function expectAdminAccessible(page: Page) {
  const found = await axeViolations(page)
  for (const violation of found) {
    if (violation.id !== "button-name") continue
    const inFrame = await Promise.all(
      violation.nodes.map(({ target }) =>
        page
          .locator(String(target[0]))
          .evaluate((button) => !!button.closest("#medusa") && !button.closest("main"))
      )
    )
    violation.nodes = violation.nodes.filter((_, at) => !inFrame[at])
  }
  expect(found.filter(({ nodes }) => nodes.length > 0)).toEqual([])
}

/** The page runs over no side of its room. Admin scrolls inside `main`, never the document. */
export async function expectNoSidewaysScroll(page: Page) {
  const over = await page
    .getByRole("main")
    .evaluate((main) => [main, main.parentElement!].map((box) => box.scrollWidth - box.clientWidth))
  expect(over).toEqual([0, 0])
}
