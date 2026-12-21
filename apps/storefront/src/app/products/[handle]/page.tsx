import { formatINR, fullStop, optionLine } from "@artisankatha/shared"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { AddToBag } from "@/components/commerce/add-to-bag"
import { ChalkAside } from "@/components/editorial/chalk-aside"
import { categoryCrumb, craftCrumb, CRUMBS } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { AboutPiece } from "@/components/piece/about-piece"
import { CraftPassage } from "@/components/piece/craft-passage"
import { DeliveryCheck } from "@/components/piece/delivery-check"
import { DispatchLineView } from "@/components/piece/dispatch-line"
import { OptionPicker } from "@/components/piece/option-picker"
import { PieceGallery } from "@/components/piece/piece-gallery"
import { PieceRecord } from "@/components/piece/piece-record"
import { ReservedRow } from "@/components/piece/reserved-row"
import { SimilarPieces } from "@/components/piece/similar-pieces"
import { SoldNoteView } from "@/components/piece/sold-note"
import { StockLineView } from "@/components/piece/stock-line"
import { flushLink } from "@/components/ui/button-variants"
import { buyRow } from "@/lib/bag"
import { cardPiece } from "@/lib/catalogue"
import { readCraftContent } from "@/lib/content"
import { readViewerAvailability } from "@/lib/data/availability"
import { readBag } from "@/lib/data/bag"
import { readCraftCount, readPiece, readProduct, storeToday } from "@/lib/data/pieces"
import { readPauseNotice } from "@/lib/data/storefront"
import { env } from "@/lib/env"
import { pageContainer } from "@/lib/layout"
import type { LiveStock } from "@/lib/piece"
import {
  aboutRows,
  buyBarLine,
  dispatchLine,
  galleryPhotos,
  liveVariants,
  optionGroups,
  provenance,
  selectVariant,
  serviceLine,
  soldNote,
  variantStockLine,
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
// Below 1,024 px the page is one column.
const BUY_COLUMN =
  "mt-8 max-w-measure lg:col-span-6 lg:col-start-7 lg:row-span-2 lg:row-start-1 lg:mt-15"
// The buy column stays in view while the gallery and the record scroll, 24 px under the header's
// pinned row, on a screen tall enough to hold it (55.5rem). It keeps that place while the row is
// out of view, so it never moves as the row comes and goes (ADR 0158). A sold piece's column holds
// its record too, so it scrolls with the page. "Similar pieces" comes after the grid, never inside it: a sticky box
// stays in view only while the box that holds it is on screen, so inside the grid the column would
// stand over the row's cards.
const IN_VIEW =
  "lg:self-start lg:top-[calc(var(--header-row-height)+--spacing(6))] lg:[@media(min-height:55.5rem)]:sticky"

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** No variant read, for a piece the store doesn't show. */
const NO_READ: LiveStock = new Map()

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
 * A piece's own page, from the catalogue's product route (ADR 0114): its trail and photographs, its
 * name, its craft and place, the price of the variant `?variant=` names, an assorted design's note,
 * the option picker, the stock and dispatch lines, the buy row and its terms, the delivery check,
 * then its story and facts with its delivery and seller rows, then the passage on its craft, then
 * "Similar pieces". The page asks for the piece, the bag, its variants as they stand now and the
 * store's pause side by side: the bag and the variants at each request, the others from the cache.
 * The variants are asked for as soon as the piece names them, as the holder of the bag the cookie
 * names sees them, so their own payment's hold never counts against them (ADR 0137). It reads
 * each variant's state once (liveVariants), and chooses, picks and states from that. A variant the
 * stall has none of shows no buy row, as in the old store (ADR 0077), and no delivery check. One
 * whose last pieces other shoppers are paying for keeps its row turned off, and Check again under
 * its stock line, with the delivery check, as in the old store. The check is an island that asks
 * the backend when the shopper presses Check, so the page reads nothing more for it.
 *
 * Once every variant has sold the page leads with that, over the price in dust, and then with the
 * way on to the craft's other pieces; its story and facts follow in the same column. It has nothing
 * to buy and no passage on its craft, since the note leads there (DESIGN.md, "A sold piece's page").
 */
export default async function PiecePage({ params, searchParams }: Props) {
  const [{ handle }, search] = await Promise.all([params, searchParams])
  const asked = readProduct(handle)
  const [piece, bag, stock, pauseNotice] = await Promise.all([
    asked,
    readBag(),
    // Asked as soon as the piece names its variants, beside the bag's read.
    asked.then((found) =>
      found ? readViewerAvailability(found.variants.map((variant) => variant.id)) : NO_READ
    ),
    readPauseNotice(),
  ])
  if (!piece) notFound()
  const { product, facts, craft } = piece
  const variants = liveVariants(piece, stock)
  const selected = selectVariant(variants, search.variant)
  // The variants were read a moment ago: a held one says when.
  const line = variantStockLine(selected, facts, new Date())
  const dispatch = dispatchLine(facts, selected.availability)
  const groups = optionGroups(variants, selected, stock)
  const row = buyRow(bag, selected.id, facts.stock_nature, stock)
  const price = formatINR(selected.price_paise)
  const option = optionLine(piece, selected)
  const today = storeToday()
  // A stock read that failed keeps the buy row, whatever the cached answer said (ADR 0114).
  const sold = !row && variants.every((variant) => variant.availability === "sold_out")
  const [content, craftCount] = await Promise.all([
    sold ? null : readCraftContent(craft.handle),
    readCraftCount(craft.handle),
  ])
  const note = sold ? soldNote(craft, craftCount) : null
  // The trail ends at the piece's kind, since the h1 names the piece.
  const trail = [
    CRUMBS.home,
    CRUMBS.shop,
    ...(product.category ? [categoryCrumb(product.category)] : []),
  ]
  // What both columns say the same: what the piece is called, and its craft and place.
  const named = (
    <>
      {product.subtitle ? <p className="mt-2 text-body text-dust">{product.subtitle}</p> : null}
      <p className="mt-4">
        <Link href={{ pathname: craftCrumb(craft).path }} className="font-bold">
          {craft.name}
        </Link>
        {provenance(facts)}
      </p>
    </>
  )
  // Every price the store shows includes GST (ADR 0117).
  const gst = <span className="text-small text-dust">incl. GST</span>
  const assorted =
    facts.is_assorted && facts.assorted_note ? (
      <p className="mt-3 text-body text-kajal">{fullStop(facts.assorted_note)}</p>
    ) : null
  const record = (
    <>
      <AboutPiece description={product.description} rows={aboutRows(facts)} />
      <PieceRecord piece={piece} variant={selected} price={price} />
    </>
  )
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
        {sold ? (
          <div className={BUY_COLUMN}>
            <h1 className="text-h1">{product.title}</h1>
            {named}
            {line ? <StockLineView line={line} className="mt-6" /> : null}
            <p className="mt-3 flex flex-wrap items-baseline gap-x-2">
              <span className="font-bold text-dust tabular-nums">{price}</span> {gst}
            </p>
            {assorted}
            {note ? <SoldNoteView note={note} path={craftCrumb(craft).path} /> : null}
            <div className="mt-8">{record}</div>
          </div>
        ) : (
          <>
            <div className={`${BUY_COLUMN} ${IN_VIEW}`}>
              <ChalkAside state="piecePage" />
              <h1 className="mt-2 text-h1">{product.title}</h1>
              {named}
              <p className="mt-6 flex flex-wrap items-baseline gap-x-2">
                <span className="text-price tabular-nums">{price}</span> {gst}
              </p>
              {option ? (
                // A choice keeps the page's place and changes the price: said once it has, as a
                // status.
                <p role="status" className="sr-only">{`${price}. ${fullStop(option)}`}</p>
              ) : null}
              {assorted}
              {groups.length > 0 ? (
                <OptionPicker groups={groups} handle={product.handle} className="mt-6" />
              ) : null}
              {line ? <StockLineView line={line} /> : null}
              {row?.kind === "reserved" ? (
                // The piece reads afresh at its own address, outside the stock line the turned-off
                // buttons name, and the page keeps its place.
                <Link
                  href={{
                    pathname: `/products/${product.handle}`,
                    ...(piece.variants.length > 1 ? { query: { variant: selected.id } } : {}),
                  }}
                  scroll={false}
                  className={flushLink}
                >
                  Check again
                </Link>
              ) : null}
              {dispatch ? <DispatchLineView line={dispatch} /> : null}
              {row?.kind === "add" ? (
                <AddToBag
                  holdsAll={row.holdsAll}
                  choice={row.choice}
                  oneAtATime={row.oneAtATime}
                  handle={product.handle}
                  variantId={selected.id}
                  price={price}
                  barLine={buyBarLine(piece, selected)}
                  terms={serviceLine(facts)}
                  pauseNotice={pauseNotice}
                />
              ) : row?.kind === "reserved" ? (
                <ReservedRow terms={serviceLine(facts)} pauseNotice={pauseNotice} />
              ) : null}
              {row ? (
                // Keyed on the variant, so another choice starts with no answer of the last.
                <div className="mt-6">
                  <DeliveryCheck
                    key={selected.id}
                    handle={product.handle}
                    variantId={selected.id}
                  />
                </div>
              ) : null}
            </div>
            <div className={RECORD_CELL}>{record}</div>
          </>
        )}
      </div>
      {content ? <CraftPassage craft={craft} content={content} count={craftCount} /> : null}
      <SimilarPieces pieces={piece.similar.map((card) => cardPiece(card, today))} />
    </div>
  )
}
