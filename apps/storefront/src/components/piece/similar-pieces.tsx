import { PieceGrid } from "@/components/piece/piece-card"
import type { Piece } from "@/lib/piece"

/** "Similar pieces" shows from this many: two would leave a wide row half empty. */
const SIMILAR_MIN = 3

/** One row of cards: two on a phone, three from 640 px and four from 1,024 px. */
const oneRow = (index: number) =>
  index === 2 ? "max-sm:hidden" : index === 3 ? "max-lg:hidden" : undefined

/**
 * "Similar pieces" at the end of a piece's page, or nothing while the stall has fewer than three.
 * The row stands below the first screen at every width, so each photograph waits until its card
 * nears the screen, and a card the row hides never fetches its photograph. The gallery's first
 * photograph stays the one the page fetches first. Sections are 48 px apart, and 64 px from
 * 1,440 px (DESIGN.md's `spacing.section`).
 */
export function SimilarPieces({ pieces }: { pieces: readonly Piece[] }) {
  if (pieces.length < SIMILAR_MIN) return null
  return (
    <section aria-labelledby="similar-heading" className="mt-12 xl:mt-16">
      <h2 id="similar-heading" className="text-h2 text-kajal">
        Similar pieces
      </h2>
      <PieceGrid
        pieces={pieces}
        as="h3"
        className="mt-6 lg:mt-8"
        cellClassName={oneRow}
        photoFetch={() => "lazy"}
      />
    </section>
  )
}
