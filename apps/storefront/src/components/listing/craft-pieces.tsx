import type { CatalogSort, Craft, FacetKey, ListingState } from "@artisankatha/shared"

import { CRUMBS, craftCrumb } from "@/components/layout/navigation"
import { EndPanel } from "@/components/listing/end-panel"
import { ListingForm } from "@/components/listing/listing-page"
import { ScopeEmpty } from "@/components/listing/scope-empty"
import type { Listing } from "@/lib/catalogue"
import { CRAFT_PIECES, craftCount, craftEndPanel } from "@/lib/crafts"
import { listingNoun, listingView } from "@/lib/listing"
import { withoutArrivalBadge, withoutCraftLine, type Piece } from "@/lib/piece"

const HEADING = "pieces-heading"

/**
 * A craft's pieces for sale, the last section of its page: the listing scoped to the craft, under an
 * h2 that counts them, "35 Kantha pieces". The page already names the craft and its district, so the
 * cards leave them out. After the last card of the last page the end panel says what else there is:
 * the pieces its filters leave out, or the other crafts (DESIGN.md).
 */
export function CraftPieces({
  craft,
  filters,
  sort,
  catalogue,
  total,
  others,
}: {
  craft: Craft
  /** The values the address filters by, and its batch. */
  filters: Pick<ListingState, FacetKey | "batch">
  /** The sort order the cards are in. */
  sort: CatalogSort
  catalogue: Listing
  /** How many of the craft's pieces are for sale, whatever the address filters. */
  total: number
  /** The names of the other crafts with pieces for sale, in the stall's order. */
  others: readonly string[]
}) {
  const path = `${craftCrumb(craft).path}#${CRAFT_PIECES}`
  const view = listingView({ path, filters, sort, catalogue })
  const count = (
    <h2 id={HEADING} className="text-h2 lining-nums">
      {craftCount(craft, catalogue, view.applied)}
    </h2>
  )
  // What the page already says, its cards leave out: the craft and its district, and, while a
  // batch's chip is there, the day its pieces arrived.
  const withoutSaid = (piece: Piece) =>
    withoutCraftLine(view.batch ? withoutArrivalBadge(piece) : piece)
  const end =
    catalogue.page < catalogue.page_count
      ? null
      : craftEndPanel({
          craft,
          others,
          outside: total - catalogue.total,
          total,
          noun: listingNoun(catalogue, view.applied, 1),
        })
  return (
    <section id={CRAFT_PIECES} aria-labelledby={HEADING} className="mt-12 scroll-mt-6 xl:mt-16">
      {view.bare ? (
        // A craft empties the day its last piece sells. The rest of the stall is one step away.
        <>
          <div className="mb-6">{count}</div>
          <ScopeEmpty wayOn={{ label: "See all pieces", path: CRUMBS.shop.path }} as="h3" />
        </>
      ) : (
        <ListingForm
          view={view}
          catalogue={catalogue}
          scope={{ kind: "craft", handle: craft.handle, total }}
          name={craft.name}
          count={count}
          countFirst
          cards={catalogue.cards.map(withoutSaid)}
          as="h3"
          // The story stands above them, so they are below the first screen at every width, and
          // their photographs wait until they near it.
          photoFetch={() => "lazy"}
        >
          {end ? (
            <EndPanel
              copy={end}
              href={end.action.to === "crafts" ? { pathname: CRUMBS.crafts.path } : view.cleared}
            />
          ) : null}
        </ListingForm>
      )}
    </section>
  )
}
