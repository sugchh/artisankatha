import { formatINR } from "@artisankatha/shared"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { AddToBag } from "@/components/commerce/add-to-bag"
import { Photograph } from "@/components/piece/photograph"
import { quantityIn } from "@/lib/bag"
import { readBag } from "@/lib/data/bag"
import { readPiece } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"

type Props = Readonly<{ params: Promise<{ handle: string }> }>

// How wide the photograph is: half the page's column from 1,024 px, and the whole column below.
const SIZES =
  "(min-width: 90rem) 644px, (min-width: 64rem) 45vw, (min-width: 48rem) calc(100vw - 4rem), calc(100vw - 2.5rem)"

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The tab's title: the piece's name, or "Page not found" for a handle the stall doesn't have. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params
  const piece = await readPiece(handle)
  return { title: piece ? piece.title : "Page not found" }
}

/** A piece's own page: its photograph, then its name, its price and its description. */
export default async function PiecePage({ params }: Props) {
  const { handle } = await params
  const [piece, bag] = await Promise.all([readPiece(handle), readBag()])
  if (!piece) notFound()
  return (
    <div className={`${pageContainer} py-12 lg:grid lg:grid-cols-2 lg:gap-x-6`}>
      {/* The page's largest paint, so the browser fetches it first. */}
      <Photograph src={piece.photo} width={960} sizes={SIZES} fetch="high" />
      <div className="mt-8 lg:mt-0">
        <h1 className="text-h1">{piece.title}</h1>
        <p className="mt-6 text-price tabular-nums">{formatINR(piece.price)}</p>
        <AddToBag handle={piece.handle} inBag={quantityIn(bag, piece.variantId)} />
        {piece.description ? (
          <p className="mt-6 max-w-measure whitespace-pre-line">{piece.description}</p>
        ) : null}
      </div>
    </div>
  )
}
