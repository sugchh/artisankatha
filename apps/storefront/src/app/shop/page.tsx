import { listingSearch, parseListingParams, type SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { EmptyState } from "@/components/feedback/empty-state"
import { ListingPagination } from "@/components/listing/listing-pagination"
import { PieceGrid } from "@/components/piece/piece-card"
import { buttonVariants } from "@/components/ui/button-variants"
import { readCatalog } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"
import { listingMetadata } from "@/lib/seo/canonical"

type Props = Readonly<{ searchParams: Promise<SearchParams> }>

const NAME = "All pieces"

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return listingMetadata({
    name: NAME,
    description: "Every piece in the stall, the newest first, each with its photograph and price.",
    path: "/shop",
    params: await searchParams,
  })
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The shop: every piece in the stall, the newest first, 24 to a page. */
export default async function ShopPage({ searchParams }: Props) {
  const { page } = parseListingParams(await searchParams)
  const catalogue = await readCatalog({ page })
  // A page past the last is an address nobody was given.
  if (page > 1 && page > catalogue.page_count) notFound()
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">{NAME}</h1>
      {catalogue.total === 0 ? (
        // No count over nothing. The shop is where every other way leads, so this one leads home.
        <div className="mt-8">
          <EmptyState
            heading="No pieces here right now"
            sentence="The pieces here have found homes, or the next batch hasn't arrived yet."
            action={
              <Link href="/" className={buttonVariants({ variant: "outline" })}>
                Back to home
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {/* The page's one status. Next.js reads the new title out after a page turn. */}
          <p role="status" className="mt-3 font-bold">
            {catalogue.total === 1 ? "1 piece" : `${catalogue.total} pieces`}
          </p>
          <PieceGrid pieces={catalogue.cards} as="h2" className="mt-8" />
          {catalogue.page_count > 1 ? (
            <ListingPagination
              page={catalogue.page}
              pageCount={catalogue.page_count}
              hrefFor={(to) => ({ pathname: "/shop", search: listingSearch({ page: to }) })}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
