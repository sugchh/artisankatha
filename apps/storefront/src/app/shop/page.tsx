import { hasFilters, parseListingParams, type SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { CRUMBS } from "@/components/layout/navigation"
import { ListingPage } from "@/components/listing/listing-page"
import { TypeRail } from "@/components/listing/type-rail"
import { listingDescription } from "@/lib/copy"
import { readCatalog, readItemTypes } from "@/lib/data/pieces"
import { hasPage } from "@/lib/listing"
import { listingMetadata } from "@/lib/seo/canonical"
import { markedType } from "@/lib/type-rail"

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
 * The shop, under the Shop by type rail: every piece in the stall, or one arrival batch's, in the
 * sort order its address asks for, 24 to a page.
 */
export default async function ShopPage({ searchParams }: Props) {
  const state = parseListingParams(await searchParams)
  // The rail's types are read beside the listing. The read never fails: with no types, no rail.
  const itemTypes = readItemTypes()
  const catalogue = await readCatalog(state)
  // A page past the last is an address nobody was given.
  if (!hasPage(catalogue)) notFound()
  // Every piece in the stall, whatever the address filters: the filter sheet's line and the end
  // panel count them, and an empty result shows the newest.
  const stall = hasFilters(state) ? await readCatalog() : catalogue
  return (
    <>
      {/* The rail's tiles lead to this page, so it marks the one whose type alone narrows it. */}
      <TypeRail types={await itemTypes} marked={markedType(state)} />
      <ListingPage
        trail={[CRUMBS.home]}
        page={CRUMBS.shop}
        filters={state}
        sort={state.sort}
        catalogue={catalogue}
        whole={stall}
        stall={stall}
        scope={{ kind: "stall" }}
        // The shop is where every other way leads, so an empty one leads home.
        wayOn={{ label: "Back to home", path: CRUMBS.home.path }}
      />
    </>
  )
}
