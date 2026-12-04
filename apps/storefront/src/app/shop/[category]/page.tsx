import { parseListingParams, type SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { CRUMBS, type Crumb } from "@/components/layout/navigation"
import { ListingPage } from "@/components/listing/listing-page"
import { listingDescription } from "@/lib/copy"
import { readCategory, type Category } from "@/lib/data/category"
import { readCatalog } from "@/lib/data/pieces"
import { hasPage } from "@/lib/listing"
import { listingMetadata } from "@/lib/seo/canonical"

// One file is the page of every kind of piece: Next.js hands it the folder's part of the address
// as `params.category`. Textiles, Home and living, Art and Jewellery are categories in Medusa, so
// a category the operator adds in Admin has its page without a change here (ADR 0055).

type Props = Readonly<{
  params: Promise<{ category: string }>
  searchParams: Promise<SearchParams>
}>

/** A category as a step of a trail: its name, and its page's path. */
const crumb = (category: Category): Crumb => ({
  name: category.name,
  path: `${CRUMBS.shop.path}/${category.handle}`,
})

/** The tab's title and the canonical, or "Page not found" for a handle Medusa has no category for. */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ category: handle }, search] = await Promise.all([params, searchParams])
  const category = await readCategory(handle)
  if (!category) return { title: "Page not found" }
  return listingMetadata({
    name: category.name,
    description: category.description ?? listingDescription(`${category.name} from the stall`),
    path: crumb(category).path,
    params: search,
  })
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** One kind of piece: the pieces of a category, in the sort order its address asks for, 24 to a page. */
export default async function CategoryPage({ params, searchParams }: Props) {
  const [{ category: handle }, search] = await Promise.all([params, searchParams])
  const category = await readCategory(handle)
  // A handle Medusa has no category for is an address nobody was given.
  if (!category) notFound()
  const { type, price, sort, page } = parseListingParams(search)
  const catalogue = await readCatalog({ category: category.handle, type, price, sort, page })
  if (!hasPage(catalogue)) notFound()
  // The filter sheet's line counts every piece in the category, whatever the address filters.
  const whole =
    type.length > 0 || price.length > 0
      ? await readCatalog({ category: category.handle })
      : catalogue
  return (
    <ListingPage
      trail={[CRUMBS.home, CRUMBS.shop]}
      page={crumb(category)}
      intro={category.description}
      filters={{ type, price }}
      sort={sort}
      catalogue={catalogue}
      scope={{ category: category.handle, total: whole.total }}
      // A category empties the day its last piece sells. The rest of the stall is one step away.
      wayOn={{ label: "See all pieces", path: CRUMBS.shop.path }}
    />
  )
}
