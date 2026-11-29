import { formatINR } from "@artisankatha/shared"
import Image from "next/image"
import Link from "next/link"
import type { Piece } from "@/lib/piece"

/** When the browser fetches a photograph: first, at once, or when its card nears the screen. */
export type PhotoFetch = "high" | "eager" | "lazy"

// How wide a card is in each layout of the grid. The browser reads this before it lays the
// page out, and picks a photograph of that width.
const SIZES = "(min-width: 90rem) 310px, (min-width: 64rem) 22vw, (min-width: 40rem) 30vw, 44vw"

/** One piece in a listing: its photograph in a 4:5 khadi well, then its name and its price. */
export function PieceCard({ piece, fetch = "lazy" }: { piece: Piece; fetch?: PhotoFetch }) {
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
      <h2 className="mt-3 text-body font-medium">
        <Link
          href={`/products/${piece.handle}`}
          prefetch={false}
          className="card-link text-kajal no-underline hover:underline"
        >
          {piece.title}
        </Link>
      </h2>
      <p className="mt-1 text-lead font-bold tabular-nums">{formatINR(piece.price)}</p>
    </article>
  )
}
