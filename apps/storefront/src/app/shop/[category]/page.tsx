import { hasFilters, parseListingParams, type SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { categoryCrumb, CRUMBS } from "@/components/layout/navigation"
import { ListingPage } from "@/components/listing/listing-page"
import { TypeRail } from "@/components/listing/type-rail"
import { listingDescription } from "@/lib/copy"
import { readCategory } from "@/lib/data/category"
import { readCatalog, readItemTypes } from "@/lib/data/pieces"
import { hasPage, scopeQuery } from "@/lib/listing"
import { listingMetadata } from "@/lib/seo/canonical"

// One file is the page of every kind of piece: Next.js hands it the folder's part of the address
// as `params.category`. Textiles, Home and living, Art and Jewellery are categories in Medusa, so
// a category the operator adds in Admin has its page without a change here (ADR 0055).

type Props = Readonly<{
  params: Promise<{ category: string }>
  searchParams: Promise<SearchParams>
}>

/** The tab's title and the canonical, or "Page not found" for a handle Medusa has no category for. */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ category: handle }, search] = await Promise.all([params, searchParams])
  const category = await readCategory(handle)
  if (!category) return { title: "Page not found" }
  return listingMetadata({
    name: category.name,
    description: category.description ?? listingDescription(`${category.name} from the stall`),
    path: categoryCrumb(category).path,
    params: search,
  })
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/**
 * One kind of piece, under the Shop by type rail: the pieces of a category, in the sort order its
 * address asks for, 24 to a page.
 */
export default async function CategoryPage({ params, searchParams }: Props) {
  const [{ category: handle }, search] = await Promise.all([params, searchParams])
  const category = await readCategory(handle)
  // A handle Medusa has no category for is an address nobody was given.
  if (!category) notFound()
  const state = parseListingParams(search)
  const itemTypes = readItemTypes()
  const scope = { kind: "category", handle: category.handle } as const
  const [catalogue, stall] = await Promise.all([
    readCatalog({ ...state, ...scopeQuery(scope) }),
    // The whole stall, which the end panel leads on to.
    readCatalog(),
  ])
  if (!hasPage(catalogue)) notFound()
  // Every piece in the category, whatever the address filters: the filter sheet's line and the end
  // panel count them, and an empty result shows the newest.
  const whole = hasFilters(state) ? await readCatalog(scopeQuery(scope)) : catalogue
  return (
    <>
      {/* Each tile leads to the whole shop's listing of its type, so none is this page. */}
      <TypeRail types={await itemTypes} marked={null} />
      <ListingPage
        trail={[CRUMBS.home, CRUMBS.shop]}
        page={categoryCrumb(category)}
        intro={category.description}
        filters={state}
        sort={state.sort}
        catalogue={catalogue}
        whole={whole}
        stall={stall}
        scope={scope}
        // A category empties the day its last piece sells. The rest of the stall is one step away.
        wayOn={{ label: "See all pieces", path: CRUMBS.shop.path }}
      />
    </>
  )
}
