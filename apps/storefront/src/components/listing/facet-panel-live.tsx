"use client"
// From 1,440 px a box ticked in the facet panel applies at once, once the page's scripts run.

import type { CatalogSort } from "@artisankatha/shared"
import { useRouter } from "next/navigation"
import { useLayoutEffect, useRef, type FormEvent, type ReactNode } from "react"

import { panelAddress } from "@/lib/listing"
import { useMediaQuery, WIDE_SCREEN } from "@/lib/media-query"

// The server writes the facet panel's boxes as fields of the listing's GET form, and its "Show
// pieces" submits them with no script (facet-panel.tsx). From 1,440 px, once this island runs, a
// tick asks the router at once for the address the listing's links write, and "Show pieces" hides.
// The page keeps its place. The panel is drawn afresh for each state (listing-page.tsx keys it),
// so the box the shopper ticked comes back as a new element. Before the browser paints it, each
// "Show 8 more" the shopper had open opens again, and the focus goes back to the box. So a tick
// changes the count and the cards, and nothing else the shopper sees (ADR 0066).

/** The box a shopper ticked, by its field, and the groups whose "Show 8 more" stood open. */
type Tick = Readonly<{ name: string; value: string; open: readonly string[] }>

export function FacetPanelLive({
  path,
  sort,
  state,
  children,
}: {
  /** The listing's own path. The server hands it over, so no address comes from the browser. */
  path: string
  /** The listing's sort order, which a tick keeps. */
  sort: CatalogSort
  /** The address's state, which keys the panel. It changes once the new state is drawn. */
  state: string
  /** The facet panel, drawn by the server. */
  children: ReactNode
}) {
  // Null in the server's HTML and while the page hydrates, so "Show pieces" stays until then.
  const wide = useMediaQuery(WIDE_SCREEN)
  const router = useRouter()
  const root = useRef<HTMLDivElement>(null)
  const ticked = useRef<Tick | null>(null)

  useLayoutEffect(() => {
    const tick = ticked.current
    const panel = root.current
    ticked.current = null
    if (!tick || !panel) return
    for (const facet of tick.open) {
      const more = panel.querySelector<HTMLDetailsElement>(
        `[data-facet="${CSS.escape(facet)}"] details`
      )
      if (more) more.open = true
    }
    panel
      .querySelector<HTMLInputElement>(
        `input[name="${CSS.escape(tick.name)}"][value="${CSS.escape(tick.value)}"]`
      )
      ?.focus({ preventScroll: true })
  }, [state])

  const apply = (event: FormEvent<HTMLDivElement>) => {
    const box = event.target
    if (!wide || !(box instanceof HTMLInputElement) || box.type !== "checkbox" || !box.form) return
    const open = [...event.currentTarget.querySelectorAll("[data-facet]:has(> details[open])")]
    ticked.current = {
      name: box.name,
      value: box.value,
      open: open.map((group) => group.getAttribute("data-facet") ?? ""),
    }
    // The page keeps its place, so the panel stays where it was under the shopper's pointer.
    router.push(panelAddress(path, new FormData(box.form), sort), { scroll: false })
  }

  return (
    <div ref={root} data-panel-live={wide ? "" : undefined} onChange={apply}>
      {children}
    </div>
  )
}
