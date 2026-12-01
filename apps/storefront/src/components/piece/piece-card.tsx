import { formatINR } from "@artisankatha/shared"
import Image from "next/image"
import Link from "next/link"
import type { Piece } from "@/lib/piece"
import { cn } from "@/lib/utils"

/** When the browser fetches a photograph: first, at once, or when its card nears the screen. */
type PhotoFetch = "high" | "eager" | "lazy"

/**
 * The fetch of a card's photograph by its place in a grid that opens in the first screen: the
 * first two cards are a phone's first row, and the first four a wide screen's.
 */
const firstRowFetch = (index: number): PhotoFetch =>
  index < 2 ? "high" : index < 4 ? "eager" : "lazy"

/** A grid of cards: two across on a phone, three from 640 px and four from 1,024 px. */
const PIECE_GRID =
  "grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-7 md:gap-y-8 lg:grid-cols-4 lg:gap-x-6"

// A card takes three of the grid's rows: its photograph, its name, its price. Each row is as tall
// as the tallest card's in that row, so the prices of a row stay on one line when one name takes
// two lines. The cell and the card inside it are both subgrids, so the card's parts reach the
// grid's rows. Their own row gap is 0: the grid's gap goes between rows of cards, not inside one.
const SUBGRID = "row-span-3 grid grid-rows-subgrid gap-y-0"

// How wide a card is in each layout of the grid. The browser reads this before it lays the
// page out, and picks a photograph of that width.
const SIZES = "(min-width: 90rem) 310px, (min-width: 64rem) 22vw, (min-width: 40rem) 30vw, 44vw"

/**
 * The pieces as a list of cards. Their names are h2 straight under the page's h1, and h3 under a
 * section's h2. `cellClassName` gives a card's cell classes by its place, for a card that a narrow
 * row leaves out.
 */
export function PieceGrid({
  pieces,
  as,
  className,
  cellClassName,
}: {
  pieces: readonly Piece[]
  as: "h2" | "h3"
  className?: string
  cellClassName?: (index: number) => string | undefined
}) {
  return (
    <ul role="list" className={cn(PIECE_GRID, className)}>
      {pieces.map((piece, index) => (
        <li key={piece.handle} className={cn(SUBGRID, cellClassName?.(index))}>
          <PieceCard piece={piece} as={as} fetch={firstRowFetch(index)} />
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
}: {
  piece: Piece
  as: "h2" | "h3"
  fetch: PhotoFetch
}) {
  return (
    <article className={`relative ${SUBGRID}`}>
      {piece.photo ? (
        <Image
          src={piece.photo}
          alt=""
          width={640}
          height={800}
          sizes={SIZES}
          loading={fetch === "lazy" ? "lazy" : "eager"}
          fetchPriority={fetch === "high" ? "high" : undefined}
          className="aspect-piece w-full rounded-md bg-khadi object-cover"
        />
      ) : (
        <div className="aspect-piece rounded-md bg-khadi" />
      )}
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
