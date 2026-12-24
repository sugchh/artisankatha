import AxeBuilder from "@axe-core/playwright"
import { expect, type Page } from "@playwright/test"

import { WCAG_TAGS, waitForStillPage } from "../browse/checks"

// The checks of a page of the store's own in Admin, which stands inside the dashboard's frame: the
// bar at the top and the menu at the side, which are Medusa's.

/** Every button of the dashboard's frame. A dialog stands outside `#medusa`. */
const FRAME_BUTTONS = "#medusa button:not(main *)"

/**
 * axe with the WCAG 2.2 AA tags on the whole page, any dialog over it included. One fault of the
 * dashboard's frame is on every page of Admin: Medusa 2.23.1 gives the icon buttons of its bar and
 * of its settings' menu no name. So the rule that a button has a name leaves the frame's buttons
 * out, and every other rule reads them too.
 */
export async function expectAdminAccessible(page: Page) {
  await waitForStillPage(page)
  const NAMED = "button-name"
  for (const axe of [
    new AxeBuilder({ page }).withTags(WCAG_TAGS).disableRules(NAMED),
    new AxeBuilder({ page }).withRules(NAMED).exclude(FRAME_BUTTONS),
  ]) {
    expect((await axe.analyze()).violations).toEqual([])
  }
}

/** The page runs over no side of its room. Admin scrolls inside `main`, never the document. */
export async function expectNoSidewaysScroll(page: Page) {
  const over = await page
    .getByRole("main")
    .evaluate((main) => [main, main.parentElement!].map((box) => box.scrollWidth - box.clientWidth))
  expect(over).toEqual([0, 0])
}
