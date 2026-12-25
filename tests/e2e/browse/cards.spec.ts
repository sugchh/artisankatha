import { expect, test } from "@playwright/test"

import { waitForStreamedSections } from "./checks"

// The store's own check of the piece cards, beside the old listing journey (ADR 0052). A row of
// cards can be compared at a glance only when its prices share one line, also where a name takes
// two lines. The seed's six names wrap that way at each of these widths: two, three and five
// cards across (ADR 0176).

for (const width of [360, 640, 1024] as const) {
  test(`at ${width} px the prices of a row share one line, whichever names take two`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the test sets its own widths, so it runs once, in the laptop's project")
    await page.setViewportSize({ width, height: 1024 })
    await page.goto("/shop")
    await waitForStreamedSections(page)
    const cards = await page
      .getByRole("main")
      .getByRole("article")
      .evaluateAll((articles) =>
        articles.map((article) => ({
          row: Math.round(article.getBoundingClientRect().top),
          // The name's link is inline, so the browser gives it one box for each line it takes.
          lines: article.querySelector("h2 a")!.getClientRects().length,
          price: Math.round(article.querySelector("p")!.getBoundingClientRect().top),
        }))
      )
    const rows = new Map<number, typeof cards>()
    for (const card of cards) rows.set(card.row, [...(rows.get(card.row) ?? []), card])

    // Some row mixes a name on one line with a name on two, or the check below proves nothing.
    const mixed = [...rows.values()].filter((row) => new Set(row.map((c) => c.lines)).size > 1)
    expect(mixed.length).toBeGreaterThan(0)
    for (const row of rows.values()) {
      expect(new Set(row.map((card) => card.price)).size).toBe(1)
    }
  })
}
