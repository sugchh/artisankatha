import { PieceGrid } from "@/components/piece/piece-card"
import type { Piece } from "@/lib/piece"

/**
 * "Similar pieces" at the end of a piece's page, from a single piece up (ADR 0181), or nothing while
 * the stall has none. The row stands below the first screen at every width, so each photograph waits
 * until its card nears the screen. The gallery's first photograph stays the one the page fetches
 * first. Sections are 48 px apart, and 64 px from 1,440 px (DESIGN.md's `spacing.section`).
 */
export function SimilarPieces({ pieces }: { pieces: readonly Piece[] }) {
  if (pieces.length === 0) return null
  return (
    <section aria-labelledby="similar-heading" className="mt-12 xl:mt-16">
      <h2 id="similar-heading" className="text-h2 text-kajal">
        Similar pieces
      </h2>
      <PieceGrid
        pieces={pieces}
        as="h3"
        className="mt-6 lg:mt-8"
        layout="row"
        photoFetch={() => "lazy"}
      />
    </section>
  )
}
