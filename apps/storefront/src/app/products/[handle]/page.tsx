import { formatINR } from "@artisankatha/shared"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AddToBag } from "@/components/commerce/add-to-bag"
import { categoryCrumb, CRUMBS } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { AboutPiece } from "@/components/piece/about-piece"
import { DeliveryCheck } from "@/components/piece/delivery-check"
import { DispatchLineView } from "@/components/piece/dispatch-line"
import { OptionPicker } from "@/components/piece/option-picker"
import { PieceGallery } from "@/components/piece/piece-gallery"
import { SimilarPieces } from "@/components/piece/similar-pieces"
import { StockLineView } from "@/components/piece/stock-line"
import { buyRow } from "@/lib/bag"
import { cardPiece } from "@/lib/catalogue"
import { fullStop } from "@/lib/copy"
import { readBag } from "@/lib/data/bag"
import { readAvailable, readPiece, readProduct, storeToday } from "@/lib/data/pieces"
import { env } from "@/lib/env"
import { pageContainer } from "@/lib/layout"
import { stockLine } from "@/lib/piece"
import {
  aboutRows,
  buyBarLine,
  dispatchLine,
  galleryPhotos,
  liveVariants,
  optionLine,
  optionGroups,
  selectVariant,
  serviceLine,
} from "@/lib/product"
import { productMetadata } from "@/lib/seo/canonical"
import { JsonLd, productJsonLd } from "@/lib/seo/json-ld"

type Props = Readonly<{
  params: Promise<{ handle: string }>
  searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>
}>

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

/**
 * What a search engine and a link's preview read: the piece's name, its description's first
 * sentence, its own address and its first photograph as the card. A handle the store doesn't show
 * is "Page not found".
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params
  const piece = await readPiece(handle)
  return piece ? productMetadata(piece) : { title: "Page not found" }
}

/**
 * A piece's own page, from the catalogue's product route (ADR 0114): its trail and photographs,
 * its name, the price of the variant `?variant=` names, an assorted design's note, the option
 * picker, the stock and dispatch lines, the buy row and its terms, the delivery check, then its
 * story and facts, then "Similar pieces". The page asks for the piece, the bag and the stock side by side: the bag and
 * the stock at each request, the piece from the cache. It reads each variant's stock once, as it
 * stands now (liveVariants), and chooses, picks and states from that. A variant the stall has none
 * of shows no buy row, as in the old store (ADR 0077), and no delivery check. The check is an island
 * that asks the backend when the shopper presses Check, so the page reads nothing more for it.
 */
export default async function PiecePage({ params, searchParams }: Props) {
  const [{ handle }, search] = await Promise.all([params, searchParams])
  const [piece, bag, stock] = await Promise.all([
    readProduct(handle),
    readBag(),
    readAvailable(handle),
  ])
  if (!piece) notFound()
  const { product, facts } = piece
  const variants = liveVariants(piece, stock)
  const selected = selectVariant(variants, search.variant)
  const line = stockLine(selected.available_quantity, facts.stock_nature)
  const dispatch = dispatchLine(facts, selected.availability)
  const groups = optionGroups(variants, selected, facts, stock)
  const row = buyRow(bag, selected.id, facts.stock_nature, stock)
  const price = formatINR(selected.price_paise)
  const option = optionLine(piece, selected)
  const today = storeToday()
  // The trail ends at the piece's kind, since the h1 names the piece.
  const trail = [
    CRUMBS.home,
    CRUMBS.shop,
    ...(product.category ? [categoryCrumb(product.category)] : []),
  ]
  return (
    <div className={`${pageContainer} py-12`}>
      <JsonLd data={productJsonLd(piece, stock, env().public.siteUrl)} />
      <div className="lg:grid lg:grid-cols-12 lg:gap-x-6">
        <div className={GALLERY_CELL}>
          <PageBreadcrumb trail={trail} />
          <div className="mt-4">
            <PieceGallery
              photos={galleryPhotos(product.images, facts, product.title)}
              title={product.title}
            />
          </div>
        </div>
        <div className={BUY_COLUMN}>
          <h1 className="text-h1">{product.title}</h1>
          {product.subtitle ? <p className="mt-2 text-body text-dust">{product.subtitle}</p> : null}
          {/* Every price the store shows includes GST (ADR 0117). */}
          <p className="mt-6 flex flex-wrap items-baseline gap-x-2">
            <span className="text-price tabular-nums">{price}</span>{" "}
            <span className="text-small text-dust">incl. GST</span>
          </p>
          {option ? (
            // A choice keeps the page's place and changes the price: said once it has, as a status.
            <p role="status" className="sr-only">{`${price}. ${fullStop(option)}`}</p>
          ) : null}
          {facts.is_assorted && facts.assorted_note ? (
            <p className="mt-3 text-body text-kajal">{fullStop(facts.assorted_note)}</p>
          ) : null}
          {groups.length > 0 ? (
            <OptionPicker groups={groups} handle={product.handle} className="mt-6" />
          ) : null}
          {line ? <StockLineView line={line} /> : null}
          {dispatch ? <DispatchLineView line={dispatch} /> : null}
          {row ? (
            <>
              <AddToBag
                {...row}
                handle={product.handle}
                variantId={selected.id}
                price={price}
                barLine={buyBarLine(piece, selected)}
                terms={serviceLine(facts)}
              />
              {/* Keyed on the variant, so another choice starts with no answer of the last one. */}
              <div className="mt-6">
                <DeliveryCheck key={selected.id} handle={product.handle} variantId={selected.id} />
              </div>
            </>
          ) : null}
        </div>
        <div className={RECORD_CELL}>
          <AboutPiece description={product.description} rows={aboutRows(facts)} />
        </div>
      </div>
      <SimilarPieces pieces={piece.similar.map((card) => cardPiece(card, today))} />
    </div>
  )
}
