import { formatINR } from "@artisankatha/shared"
import Link from "next/link"
import { Photograph, type PhotoFetch } from "@/components/piece/photograph"
import { Badge } from "@/components/ui/badge"
import { cardLink } from "@/components/ui/button-variants"
import type { Piece } from "@/lib/piece"
import { cn } from "@/lib/utils"

/**
 * The fetch of a card's photograph by its place in a grid that opens in the first screen: the
 * first two cards are a phone's first row, and the first four begin a wide screen's. The fifth,
 * which ends a row of five, waits until it nears the screen: on a phone it stands in the third row,
 * and would load ahead of its turn there (ADR 0176).
 */
export const firstRowFetch = (index: number): PhotoFetch =>
  index < 2 ? "high" : index < 4 ? "eager" : "lazy"

/**
 * How a grid lays its cards out. Each is two across on a phone, three from 640 px and five from
 * 1,024 px (ADR 0176), and four beside the facet panel, from 1,440 px. `grid` is a listing's.
 * `row`, one row of the newest or similar pieces, is also four across from 768 px (ADR 0073), and
 * hides a card its rows have no place for (ADR 0181).
 */
type GridLayout = "grid" | "row"

/** How many pieces a row holds where it is widest. */
export const ROW_PIECES = 5

// How wide a card is, for the browser to pick a photograph of that width before it lays the page out.
// Five across, a card is a fifth of the screen less 35 px, its share of the margins and gaps. It is
// written as a `calc` because Next.js sizes the list of files by the smallest bare `vw`, so a bare
// `17vw` would add a file to every card's list.
const FIVE_ACROSS = "(min-width: 64rem) calc(20vw - 35px)"
const FOUR_ACROSS = "(min-width: 48rem) 22vw"

/** What each layout adds to the grid's two and three across, and how wide its cards are. */
const LAYOUTS: Record<GridLayout, Readonly<{ columns: string; sizes: string }>> = {
  grid: { columns: "lg:grid-cols-5", sizes: FIVE_ACROSS },
  row: { columns: "md:grid-cols-4 lg:grid-cols-5", sizes: `${FIVE_ACROSS}, ${FOUR_ACROSS}` },
}
const WIDEST = "243px"
const GRID = "grid grid-cols-2 gap-x-3 sm:grid-cols-3 sm:gap-x-5 lg:gap-x-6"
/** The facet panel takes three of the twelve columns, and leaves a card 227 px. */
const BESIDE_PANEL = { columns: "xl:grid-cols-4", widest: "227px" } as const

/**
 * Where a row hides a card, by its place, so that none stands alone on a second line. The fifth
 * shows where the rows are three across, from 640 to 767 px, and where the row is five, from
 * 1,024 px. A sixth, which only the home has, shows from 640 to 767 px alone.
 */
const hiddenInRow = (index: number, besidePanel: boolean) =>
  index < 4
    ? undefined
    : index === 4
      ? cn("max-sm:hidden md:max-lg:hidden", besidePanel && "xl:hidden")
      : "max-sm:hidden md:hidden"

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

/**
 * The pieces as a list of cards. Their names are h2 straight under the page's h1, and one level
 * under a section's heading. `photoFetch` says how each card fetches its photograph by its place: by
 * default as the first row of a grid in the first screen. `besidePanel` says the facet panel stands
 * beside the grid from 1,440 px. `layout` is a listing's grid by default, or `row` for one row of
 * pieces.
 */
export function PieceGrid({
  pieces,
  as,
  className,
  photoFetch = firstRowFetch,
  besidePanel = false,
  layout = "grid",
}: {
  pieces: readonly Piece[]
  as: "h2" | "h3" | "h4"
  className?: string
  photoFetch?: (index: number) => PhotoFetch
  besidePanel?: boolean
  layout?: GridLayout
}) {
  const { columns, sizes } = LAYOUTS[layout]
  const cardSizes = `(min-width: 90rem) ${besidePanel ? BESIDE_PANEL.widest : WIDEST}, ${sizes}, (min-width: 40rem) 30vw, 44vw`
  return (
    <ul
      role="list"
      className={cn(GRID, columns, besidePanel && BESIDE_PANEL.columns, ROWS, className)}
    >
      {pieces.map((piece, index) => (
        <li
          key={piece.handle}
          className={cn(SUBGRID, CELL, layout === "row" && hiddenInRow(index, besidePanel))}
        >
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
