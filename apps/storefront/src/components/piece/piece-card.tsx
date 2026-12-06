import { formatINR } from "@artisankatha/shared"
import Link from "next/link"
import { Photograph, type PhotoFetch } from "@/components/piece/photograph"
import type { Piece } from "@/lib/piece"
import { cn } from "@/lib/utils"

/**
 * The fetch of a card's photograph by its place in a grid that opens in the first screen: the
 * first two cards are a phone's first row, and the first four a wide screen's.
 */
const firstRowFetch = (index: number): PhotoFetch =>
  index < 2 ? "high" : index < 4 ? "eager" : "lazy"

/**
 * How a grid lays its cards out: `grid` is two across on a phone, three from 640 px and four from
 * 1,024 px, for a listing. `four` is a row of up to four pieces that shows every one at every
 * width: two by two on a phone, four across from 768 px (ADR 0073).
 */
type GridLayout = "grid" | "four"

const GRIDS: Record<GridLayout, string> = {
  grid: "grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-7 md:gap-y-8 lg:grid-cols-4 lg:gap-x-6",
  four: "grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 sm:gap-y-7 md:grid-cols-4 md:gap-y-8 lg:gap-x-6",
}

// A card takes three of the grid's rows: its photograph, its name, its price. Each row is as tall
// as the tallest card's in that row, so the prices of a row stay on one line when one name takes
// two lines. The cell and the card inside it are both subgrids, so the card's parts reach the
// grid's rows. Their own row gap is 0: the grid's gap goes between rows of cards, not inside one.
const SUBGRID = "row-span-3 grid grid-rows-subgrid gap-y-0"

// How wide a card is in each layout of the grid. The browser reads this before it lays the
// page out, and picks a photograph of that width. From 1,440 px a card is 310 px, or 227 px when
// the facet panel takes three of the twelve columns. Four across starts at 768 px.
const sizes = (layout: GridLayout, besidePanel: boolean) =>
  layout === "four"
    ? "(min-width: 90rem) 310px, (min-width: 48rem) 22vw, 44vw"
    : `(min-width: 90rem) ${besidePanel ? "227px" : "310px"}, (min-width: 64rem) 22vw, (min-width: 40rem) 30vw, 44vw`

/**
 * The pieces as a list of cards. Their names are h2 straight under the page's h1, and h3 under a
 * section's h2. `cellClassName` gives a card's cell classes by its place, for a card that a narrow
 * row leaves out. `photoFetch` says how each card fetches its photograph by its place: by default
 * as the first row of a grid in the first screen. `besidePanel` says the facet panel stands beside
 * the grid from 1,440 px. `layout` is a listing's grid by default, or `four` for a row of pieces.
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
  as: "h2" | "h3"
  className?: string
  cellClassName?: (index: number) => string | undefined
  photoFetch?: (index: number) => PhotoFetch
  besidePanel?: boolean
  layout?: GridLayout
}) {
  const cardSizes = sizes(layout, besidePanel)
  return (
    <ul role="list" className={cn(GRIDS[layout], className)}>
      {pieces.map((piece, index) => (
        <li key={piece.handle} className={cn(SUBGRID, cellClassName?.(index))}>
          <PieceCard piece={piece} as={as} fetch={photoFetch(index)} sizes={cardSizes} />
        </li>
      ))}
    </ul>
  )
}

/** One piece in a grid: its photograph in a 4:5 khadi well, then its name and its price. */
function PieceCard({
  piece,
  as: Heading,
  fetch,
  sizes,
}: {
  piece: Piece
  as: "h2" | "h3"
  fetch: PhotoFetch
  sizes: string
}) {
  return (
    <article className={`relative ${SUBGRID}`}>
      <Photograph src={piece.photo} width={640} sizes={sizes} fetch={fetch} />
      <Heading className="mt-3 text-body font-medium">
        <Link
          href={`/products/${piece.handle}`}
          className="card-link text-kajal no-underline hover:underline"
        >
          {piece.title}
        </Link>
      </Heading>
      <p className="mt-1 text-lead font-bold tabular-nums">{formatINR(piece.price)}</p>
    </article>
  )
}
