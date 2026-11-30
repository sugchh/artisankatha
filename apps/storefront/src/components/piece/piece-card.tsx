import { formatINR } from "@artisankatha/shared"
import Image from "next/image"
import Link from "next/link"
import type { Piece } from "@/lib/piece"

/** When the browser fetches a photograph: first, at once, or when its card nears the screen. */
export type PhotoFetch = "high" | "eager" | "lazy"

/**
 * The fetch of a card's photograph by its place in a grid that opens in the first screen: the
 * first two cards are a phone's first row, and the first four a wide screen's.
 */
export const firstRowFetch = (index: number): PhotoFetch =>
  index < 2 ? "high" : index < 4 ? "eager" : "lazy"

/** A grid of cards: two across on a phone, three from 640 px and four from 1,024 px. */
export const PIECE_GRID =
  "grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-7 md:gap-y-8 lg:grid-cols-4 lg:gap-x-6"

// How wide a card is in each layout of the grid. The browser reads this before it lays the
// page out, and picks a photograph of that width.
const SIZES = "(min-width: 90rem) 310px, (min-width: 64rem) 22vw, (min-width: 40rem) 30vw, 44vw"

/**
 * One piece in a listing: its photograph in a 4:5 khadi well, then its name and its price. Its
 * name is an h2 straight under the page's h1, and an h3 under a section's h2.
 */
export function PieceCard({
  piece,
  as: Heading,
  fetch = "lazy",
}: {
  piece: Piece
  as: "h2" | "h3"
  fetch?: PhotoFetch
}) {
  return (
    <article className="relative">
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
          prefetch={false}
          className="card-link text-kajal no-underline hover:underline"
        >
          {piece.title}
        </Link>
      </Heading>
      <p className="mt-1 text-lead font-bold tabular-nums">{formatINR(piece.price)}</p>
    </article>
  )
}
