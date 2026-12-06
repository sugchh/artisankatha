import { formatINR } from "@artisankatha/shared"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AddToBag } from "@/components/commerce/add-to-bag"
import { categoryCrumb, CRUMBS } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { AboutPiece } from "@/components/piece/about-piece"
import { PieceGallery } from "@/components/piece/piece-gallery"
import { SimilarPieces } from "@/components/piece/similar-pieces"
import { quantityIn } from "@/lib/bag"
import { readBag } from "@/lib/data/bag"
import { readFirstCategory } from "@/lib/data/category"
import { readPiece, readSimilar } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"

type Props = Readonly<{ params: Promise<{ handle: string }> }>

// From 1,024 px the page's first part is a grid of 12 columns. The gallery, with the trail at its
// head, takes 6, and "About this piece" sits under it. The buy column takes the other 6, its first
// line level with the photograph's top: under the trail's 44 px and the 16 px after it (ADR 0070).
const GALLERY_CELL = "lg:col-span-6 lg:row-start-1"
const RECORD_CELL = "mt-8 lg:col-span-6 lg:row-start-2"
// The buy column stays in view while the gallery and the record scroll, 24 px under the top of
// the screen, on a screen tall enough to hold it (55.5rem). When the header's row is pinned
// (slice 23), the column stops 24 px under the row. Below 1,024 px the page is one column.
// "Similar pieces" comes after the grid, never inside it: a sticky box stays in view only while the
// box that holds it is on screen, so inside the grid the column would stand over the row's cards.
const BUY_COLUMN =
  "mt-8 max-w-measure lg:col-span-6 lg:col-start-7 lg:row-span-2 lg:row-start-1 lg:mt-15 lg:self-start lg:top-6 lg:[@media(min-height:55.5rem)]:sticky"

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The tab's title: the piece's name, or "Page not found" for a handle the stall doesn't have. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params
  const piece = await readPiece(handle)
  return { title: piece ? piece.title : "Page not found" }
}

/**
 * A piece's own page: its trail and photographs, its name, price and buy row, then its story, then
 * "Similar pieces". The similar pieces come from cached reads, so the page asks for them beside
 * the piece and the bag rather than after them.
 */
export default async function PiecePage({ params }: Props) {
  const { handle } = await params
  const [piece, bag, similar] = await Promise.all([
    readPiece(handle),
    readBag(),
    readSimilar(handle),
  ])
  if (!piece) notFound()
  const category = await readFirstCategory(piece.categories)
  // The trail ends at the piece's kind, since the h1 names the piece.
  const trail = [CRUMBS.home, CRUMBS.shop, ...(category ? [categoryCrumb(category)] : [])]
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="lg:grid lg:grid-cols-12 lg:gap-x-6">
        <div className={GALLERY_CELL}>
          <PageBreadcrumb trail={trail} />
          <div className="mt-4">
            <PieceGallery photos={piece.photos} title={piece.title} />
          </div>
        </div>
        <div className={BUY_COLUMN}>
          <h1 className="text-h1">{piece.title}</h1>
          <p className="mt-6 text-price tabular-nums">{formatINR(piece.price)}</p>
          <AddToBag
            handle={piece.handle}
            variantId={piece.variantId}
            inBag={quantityIn(bag, piece.variantId)}
          />
        </div>
        <div className={RECORD_CELL}>
          <AboutPiece description={piece.description} />
        </div>
      </div>
      <SimilarPieces pieces={similar} />
    </div>
  )
}
