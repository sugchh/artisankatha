import { formatINR } from "@artisankatha/shared"
import Link from "next/link"
import { Photograph, type PhotoFetch } from "@/components/piece/photograph"
import { Badge } from "@/components/ui/badge"
import { cardLink } from "@/components/ui/button-variants"
import type { Piece } from "@/lib/piece"
import { cn } from "@/lib/utils"

/**
 * The fetch of a card's photograph by its place in a grid that opens in the first screen: the
 * first two cards are a phone's first row, and the first four a wide screen's.
 */
export const firstRowFetch = (index: number): PhotoFetch =>
  index < 2 ? "high" : index < 4 ? "eager" : "lazy"

/**
 * How a grid lays its cards out. Both are two across on a phone and three from 640 px. `grid`, a
 * listing's, turns four across at 1,024 px. `four`, a row of pieces and the home's Just in, turns
 * four across at 768 px (ADR 0073).
 */
type GridLayout = "grid" | "four"

const GRIDS: Record<GridLayout, string> = {
  grid: "grid grid-cols-2 gap-x-3 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 lg:gap-x-6",
  four: "grid grid-cols-2 gap-x-3 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:gap-x-6",
}
// The space between two rows of cards stands under each card, inside its cell, and the grid takes the
// last row's back. A row gap of the grid's own would be the least height of every row a card spans:
// a card with no first line would keep it there, 32 px and not 12 under its photograph.
const ROWS = "gap-y-0 -mb-6 sm:-mb-7 md:-mb-8"
const CELL = "pb-6 sm:pb-7 md:pb-8"

// A card takes four of the grid's rows: its photograph, its first line, its name, its price. Each
// row is as tall as the tallest card's in that row, so the names of a row start on one line when
// one card's first line wraps and the next has none, and the prices stay on one line when one name
// takes two lines. A row with no first line keeps 12 px there, the gap under the photograph.
// The cell and the card inside it are both subgrids, so the card's parts reach the grid's rows.
const SUBGRID = "row-span-4 grid grid-rows-subgrid gap-y-0"

// How wide a card is in each layout of the grid. The browser reads this before it lays the
// page out, and picks a photograph of that width. From 1,440 px a card is 310 px, or 227 px when
// the facet panel takes three of the twelve columns. A grid of `four` turns four across at 768 px.
const sizes = (layout: GridLayout, besidePanel: boolean) =>
  `(min-width: 90rem) ${besidePanel ? "227px" : "310px"}, (min-width: ${layout === "four" ? "48rem" : "64rem"}) 22vw, (min-width: 40rem) 30vw, 44vw`

/**
 * The pieces as a list of cards. Their names are h2 straight under the page's h1, and one level
 * under a section's heading. `cellClassName` gives a card's cell classes by its place, for a card
 * that a narrow row leaves out. `photoFetch` says how each card fetches its photograph by its
 * place: by default as the first row of a grid in the first screen. `besidePanel` says the facet
 * panel stands beside the grid from 1,440 px. `layout` is a listing's grid by default, or `four`
 * for a row of pieces.
 */
export function PieceGrid({
  pieces,
  as,
  className,
  cellClassName,
  photoFetch = firstRowFetch,
  besidePanel = false,
  layout = "grid",
}: {
  pieces: readonly Piece[]
  as: "h2" | "h3" | "h4"
  className?: string
  cellClassName?: (index: number) => string | undefined
  photoFetch?: (index: number) => PhotoFetch
  besidePanel?: boolean
  layout?: GridLayout
}) {
  const cardSizes = sizes(layout, besidePanel)
  return (
    <ul role="list" className={cn(GRIDS[layout], ROWS, className)}>
      {pieces.map((piece, index) => (
        <li key={piece.handle} className={cn(SUBGRID, CELL, cellClassName?.(index))}>
          <PieceCard piece={piece} as={as} fetch={photoFetch(index)} sizes={cardSizes} />
        </li>
      ))}
    </ul>
  )
}

/**
 * One piece in a grid: its photograph in a 4:5 khadi well; 12 px below, its first line with its one
 * badge and, 8 px after it or under it on a narrow card, its craft and district, "Dokra, Bankura",
 * in Small dust; the name 4 px under the line; then its price, with "3 left" 12 px after it while a
 * small batch states its count. A card with neither has no first line, and its name sits 12 px
 * under the photograph.
 */
function PieceCard({
  piece,
  as: Heading,
  fetch,
  sizes,
}: {
  piece: Piece
  as: "h2" | "h3" | "h4"
  fetch: PhotoFetch
  sizes: string
}) {
  const { badge, craftLine } = piece
  return (
    <article className={`relative ${SUBGRID}`}>
      <Photograph src={piece.photo} width={640} sizes={sizes} fetch={fetch} />
      <div className="pt-3">
        {badge || craftLine ? (
          <p className="mb-1 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
            {badge ? <Badge kind={badge.kind}>{badge.label}</Badge> : null}
            {craftLine ? <span className="text-small text-dust">{craftLine}</span> : null}
          </p>
        ) : null}
      </div>
      <Heading className="text-body font-medium">
        <Link href={`/products/${piece.handle}`} className={cardLink}>
          {piece.title}
        </Link>
      </Heading>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
        <span className="text-lead leading-6 font-bold tabular-nums">{formatINR(piece.price)}</span>
        {piece.left === null ? null : (
          <span className="inline-flex items-center gap-1 text-small font-bold text-kajal">
            {/* An edge of its own, so forced colours still draw the dot. */}
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-pill border border-transparent bg-rani"
            />
            {`${piece.left} left`}
          </span>
        )}
      </p>
    </article>
  )
}
