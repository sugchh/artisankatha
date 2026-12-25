import { ArrowRightIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { JustInRow } from "@/components/editorial/just-in"
import { CRAFTS_OF_INDIA, HELP_AND_CONTACT, KINDS, NEW_IN } from "@/components/layout/navigation"
import { SearchField } from "@/components/layout/search-field"
import { SearchForm } from "@/components/layout/shell-islands"
import { ROW_PIECES } from "@/components/piece/piece-card"
import { FLUSH, buttonVariants, pillLink } from "@/components/ui/button-variants"
import { SEARCH_HINT, SEARCH_THE_STALL } from "@/lib/copy"
import { readNewest } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"
import { SEARCH_PATH } from "@/lib/search"

export const metadata: Metadata = { title: "Page not found" }

// The ways on, in the old store's order, after the search field.
const WAYS_ON = [NEW_IN, CRAFTS_OF_INDIA, HELP_AND_CONTACT]

/**
 * What a shopper sees at an address the store doesn't have, and for a piece it doesn't hold: what
 * happened, a search field, then ways on. On a phone, whose header folds the kinds into its menu,
 * the four kinds as pills. "Just in at the stall" ends the page with the newest pieces.
 * Everything above it is drawn without a read, so it never waits for Medusa, and a failed read
 * leaves the row out.
 */
export default function NotFound() {
  return (
    <div className="pb-12 lg:pb-16 xl:pb-24">
      <div className={`${pageContainer} pt-10 md:pt-16 lg:pt-24`}>
        <h1 className="text-display text-kajal">This page has wandered off</h1>
        <p className="mt-4 max-w-measure text-lead text-kajal lg:mt-6">
          The link may be old, or the page may have moved. Search the stall, or start from one of
          these.
        </p>
        {/* From 1,024 px the header's form is on the page too, so this one has a name of its
            own. */}
        <search aria-label={SEARCH_THE_STALL}>
          <SearchForm action={SEARCH_PATH} className="mt-8 flex gap-3">
            <SearchField
              id="not-found-search"
              height="tall"
              placeholder={SEARCH_HINT}
              className="min-w-0 flex-1 md:max-w-measure"
            />
            {/* On a phone the keyboard's Search sends it. */}
            <button
              type="submit"
              className={`${buttonVariants({ variant: "outline", size: "lg" })} max-md:hidden`}
            >
              Search
            </button>
          </SearchForm>
        </search>
        <ul role="list" className={`mt-6 flex flex-wrap gap-x-4 ${FLUSH}`}>
          {WAYS_ON.map((way) => (
            <li key={way.label}>
              <Link href={way.href} className={buttonVariants({ variant: "link" })}>
                {way.label}
                <ArrowRightIcon size={20} aria-hidden="true" focusable="false" />
              </Link>
            </li>
          ))}
        </ul>
        <nav aria-labelledby="browse-by-kind" className="mt-8 md:hidden">
          <h2 id="browse-by-kind" className="text-body font-bold text-kajal">
            Or browse by kind
          </h2>
          <ul className="mt-3 flex flex-wrap gap-3">
            {KINDS.map((kind) => (
              <li key={kind.label}>
                <Link href={kind.href} className={pillLink}>
                  {kind.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <Suspense fallback={null}>
        <NewestPieces />
      </Suspense>
    </div>
  )
}

/**
 * Just in's row, read at request time, after the part above it, which needs no read. Next.js
 * carries the not-found page in every page's answer, so this read runs with every page: the
 * shop's first page, one cache entry that every shopper shares.
 */
async function NewestPieces() {
  return (
    <JustInRow
      pieces={await readNewest(ROW_PIECES)}
      className={`${pageContainer} mt-12 lg:mt-16 xl:mt-24`}
    />
  )
}
