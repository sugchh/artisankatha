import { hasFilters, parseListingParams, type SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { CRUMBS } from "@/components/layout/navigation"
import { ListingPage } from "@/components/listing/listing-page"
import { listingDescription } from "@/lib/copy"
import { readCatalog } from "@/lib/data/pieces"
import { hasPage } from "@/lib/listing"
import { listingMetadata } from "@/lib/seo/canonical"

type Props = Readonly<{ searchParams: Promise<SearchParams> }>

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return listingMetadata({
    name: CRUMBS.shop.name,
    description: listingDescription("Every piece in the stall"),
    path: CRUMBS.shop.path,
    params: await searchParams,
  })
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/**
 * The shop: every piece in the stall, or one arrival batch's, in the sort order its address asks
 * for, 24 to a page.
 */
export default async function ShopPage({ searchParams }: Props) {
  const state = parseListingParams(await searchParams)
  const { type, price, batch, sort, page } = state
  const catalogue = await readCatalog({ type, price, batch, sort, page })
  // A page past the last is an address nobody was given.
  if (!hasPage(catalogue)) notFound()
  // The filter sheet's line counts every piece in the stall, whatever the address filters.
  const stall = hasFilters(state) ? await readCatalog() : catalogue
  return (
    <ListingPage
      trail={[CRUMBS.home]}
      page={CRUMBS.shop}
      filters={{ type, price, batch }}
      sort={sort}
      catalogue={catalogue}
      scope={{ category: null, total: stall.total }}
      // The shop is where every other way leads, so an empty one leads home.
      wayOn={{ label: "Back to home", path: CRUMBS.home.path }}
    />
  )
}
