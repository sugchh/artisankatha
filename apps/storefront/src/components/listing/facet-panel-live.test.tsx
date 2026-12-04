import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { FacetPanel } from "./facet-panel"
import { FacetPanelLive } from "./facet-panel-live"

// The live panel as the server writes it. A tick that applies at once, the focus that stays on
// its box and the page that keeps its place need a browser: listing.spec.ts's case "from 1440px
// the facet panel applies a ticked box at once" checks them (ADR 0066). A test has no Next.js
// router, so a stand-in hands one over.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

const groups = [
  {
    key: "type" as const,
    label: "Item type",
    values: [{ key: "diary", label: "Diary", count: 9, disabled: false }],
    more: [],
    applied: [],
  },
]

describe("FacetPanelLive", () => {
  it("holds the server's panel whole and marks nothing live, so Show pieces works until the scripts run", () => {
    const markup = renderToStaticMarkup(
      <FacetPanelLive path="/shop" sort="newest" state="">
        <FacetPanel groups={groups} />
      </FacetPanelLive>
    )

    // No data-panel-live on the island's own element: "Show pieces" stays in sight.
    expect(markup).toMatch(/^<div><search id="listing-filters"/)
    expect(markup).toMatch(/<input type="checkbox"[^>]* name="type" value="diary"/)
    expect(markup).toMatch(/<button type="submit"[^>]*>Show pieces<\/button><\/search><\/div>$/)
  })
})
