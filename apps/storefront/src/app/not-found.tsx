import { ArrowRightIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { JUST_IN_ROW, JustInRow } from "@/components/editorial/just-in"
import { CRAFTS_OF_INDIA, KINDS, NEW_IN } from "@/components/layout/navigation"
import { FLUSH, buttonVariants, pillLink } from "@/components/ui/button-variants"
import { readNewest } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"

export const metadata: Metadata = { title: "Page not found" }

// The ways on, in the old store's order. Help and contact joins with its page, so no link leads to
// a page this store doesn't build yet (ADR 0041). The search field joins with search, and the
// lead's "Search the stall" with it.
const WAYS_ON = [NEW_IN, CRAFTS_OF_INDIA]

/**
 * What a shopper sees at an address the store doesn't have, and for a piece it doesn't hold: what
 * happened, then ways on. On a phone, whose header folds the kinds into its menu, the four kinds
 * as pills. "Just in at the stall" ends the page with the four newest pieces. Everything above it
 * is drawn without a read, so it never waits for Medusa, and a failed read leaves the row out.
 */
export default function NotFound() {
  return (
    <div className="pb-12 lg:pb-16 xl:pb-24">
      <div className={`${pageContainer} pt-10 md:pt-16 lg:pt-24`}>
        <h1 className="text-display text-kajal">This page has wandered off</h1>
        <p className="mt-4 max-w-measure text-lead text-kajal lg:mt-6">
          The link may be old, or the page may have moved. Start from one of these.
        </p>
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
      pieces={await readNewest(JUST_IN_ROW)}
      className={`${pageContainer} mt-12 lg:mt-16 xl:mt-24`}
    />
  )
}
