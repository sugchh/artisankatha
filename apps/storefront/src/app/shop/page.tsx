import type { Metadata } from "next"
import Link from "next/link"

import { EmptyState } from "@/components/feedback/empty-state"
import { PieceGrid } from "@/components/piece/piece-card"
import { buttonVariants } from "@/components/ui/button-variants"
import { listPieces } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"

export const metadata: Metadata = { title: "All pieces" }

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The shop: every piece in the stall, the newest first. */
export default async function ShopPage() {
  const pieces = await listPieces(60)
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">All pieces</h1>
      {pieces.length === 0 ? (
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
          <p className="mt-3 font-bold">
            {pieces.length === 1 ? "1 piece" : `${pieces.length} pieces`}
          </p>
          <PieceGrid pieces={pieces} as="h2" className="mt-8" />
        </>
      )}
    </div>
  )
}
