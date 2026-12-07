import {
  ArrowLeftIcon,
  ArrowRightIcon,
  InfoIcon,
  MinusIcon,
  PlusIcon,
  TrashIcon,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { BuyBar } from "@/components/commerce/buy-bar"
import { CheckoutLink } from "@/components/commerce/checkout-link"
import { OrderSummary } from "@/components/commerce/order-summary"
import { ChalkAside } from "@/components/editorial/chalk-aside"
import { JUST_IN_ROW, JustInRow } from "@/components/editorial/just-in"
import { EmptyState } from "@/components/feedback/empty-state"
import { NEW_IN } from "@/components/layout/navigation"
import { Photograph, type PhotoFetch } from "@/components/piece/photograph"
import { StockMarkIcon } from "@/components/piece/stock-line"
import {
  buttonVariants,
  quietLink,
  rowButton,
  stepButton,
  stepperFrame,
} from "@/components/ui/button-variants"
import { Notice } from "@/components/ui/notice"
import { changeBagLine } from "@/lib/actions/bag"
import type { LineView } from "@/lib/bag"
import { pieces } from "@/lib/copy"
import { readBag } from "@/lib/data/bag"
import { readLines } from "@/lib/data/bag-lines"
import { readDelivery } from "@/lib/data/delivery"
import { readNewest } from "@/lib/data/pieces"
import { orderSums } from "@/lib/delivery"
import { pageContainer, phoneInset8 } from "@/lib/layout"
import type { Piece } from "@/lib/piece"

// A bag belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Your bag", robots: { index: false, follow: false } }

// From 1,024 px the lines take columns 1 to 7 of twelve, 24 px apart, and the summary columns 9 to
// 12; below, the summary follows the lines 40 px under them. A wrapping flex row draws the columns.
// With 24 px gaps a column is (100% - 16.5rem) / 12, so the lines' basis, seven columns and six
// gaps, is 7/12 of the row less 0.625rem; the gap between them, the eighth column and its two gaps,
// is 1/12 of the row and 1.625rem; and the summary takes the rest. When the summary would be
// narrower than 16rem, as with the text enlarged, the lines' basis grows to the whole row (the
// shortfall times 999, held to the row by its max-width), so the summary goes under them.
const COLUMNS = "mt-8 lg:flex lg:flex-wrap lg:gap-x-[calc(100%/12+1.625rem)] lg:gap-y-10"
// Lines are rows of comparable data, so 1 px jute rules part them and nothing boxes them. The list
// is a container, so a line can give way to the room the list has (LINE).
const LINES =
  "@container max-w-measure divide-y-1 divide-jute border-y-1 border-jute lg:max-w-full lg:min-w-0 lg:flex-[0_1_max(700%/12-0.625rem,(17rem-100%/3)*999)]"
// From 1,024 px the summary stays in view while a long bag's lines scroll, 24 px under the top of
// the screen, on a screen tall enough to hold it (40rem). Slice 23, which pins the header's row,
// moves the 24 px under the row.
const SUMMARY =
  "mt-10 max-w-measure lg:mt-0 lg:max-w-none lg:min-w-0 lg:flex-1 lg:self-start lg:top-6 lg:[@media(min-height:40rem)]:sticky"
// A line (DESIGN.md, Bag line): the photograph in a column of its own, 64 px wide, 144 px from
// 1,024 px, and the words beside it. Below 768 px the form takes the line's whole width under
// both; from 768 px it sits under the words, the photograph spanning both rows, and the words'
// row takes no more than its words, so the stepper keeps 16 px under them. 24 px between lines,
// 32 px from 1,024 px. When the list is narrower than 12rem, as with the text enlarged on a phone,
// the words go under the photograph (DESIGN.md, Panels), so a long word or amount keeps its room.
const LINE =
  "group/line grid grid-cols-[4rem_1fr] gap-x-4 py-6 md:grid-rows-[auto_1fr] lg:grid-cols-[9rem_1fr] lg:gap-x-6 lg:py-8 @max-[12rem]:grid-cols-1"
const WORDS = "min-w-0 @max-[12rem]:mt-3"
const LINE_FORM = "col-span-2 mt-4 md:col-span-1 md:col-start-2 @max-[12rem]:col-span-1"
// The name's row: the amount at the right on the name's baseline, the name wrapping in the rest.
// When 8rem of name and the amount don't fit, as with the text enlarged, the amount goes under
// the name, still at the right.
const NAME_ROW = "flex flex-wrap items-baseline gap-x-4"
const NAME_CELL = "min-w-0 flex-[1_1_8rem]"
// A line's name looks like a card's name: kajal, and underlined under the pointer. Its 4 px above
// and below make the link 32 px tall without moving the words.
const NAME = "-my-1 inline-block py-1 text-kajal no-underline hover:underline"
// The first line's photograph is fetched first: from 1,024 px it is the page's largest picture.
// The next two are on the first screen at every width, so they load at once at the browser's own
// priority; the rest wait until they near the screen.
const lineFetch = (index: number) => (index === 0 ? "high" : index < 3 ? "eager" : "lazy")

// The empty bag's row of the newest pieces sits on a phone's first screen, under the panel, so its
// first two photographs, the ones a phone shows there, are fetched first. The other two wait.
const newestFetch = (index: number) => (index < 2 ? "high" : "lazy")

/**
 * What a shopper with nothing in the bag sees (DESIGN.md, "Skeletons and empty states"): the empty
 * state, with the chalk aside over the page's one h1, one sentence and the way to the newest
 * pieces, then those pieces. A failed read of them leaves the row out, and the empty bag stays.
 * With the text enlarged on a phone, the button's side padding keeps its share of the screen.
 */
function EmptyBag({ newest }: { newest: readonly Piece[] }) {
  return (
    <div className={`${pageContainer} py-12`}>
      <EmptyState
        as="h1"
        aside={<ChalkAside state="emptyBag" />}
        heading="Your bag is empty"
        sentence="Anything you add waits here while you look around."
        action={
          <Link href={NEW_IN.href} className={`${buttonVariants({ size: "lg" })} ${phoneInset8}`}>
            See the newest pieces
            <ArrowRightIcon size={20} aria-hidden="true" focusable="false" />
          </Link>
        }
      />
      <JustInRow pieces={newest} photoFetch={newestFetch} className="mt-12 lg:mt-16 xl:mt-24" />
    </div>
  )
}

/** The id of the words that say why plus stops: the stop's own, or the notice of what changed. */
function stopReason(line: LineView): string | undefined {
  if (line.stepper?.note) return `note-${line.id}`
  return line.notice ? `notice-${line.id}` : undefined
}

/**
 * A line's form: minus and plus in the stepper, then Remove, each a submit button that names the
 * quantity a press asks for. A stopped button stays in place and focusable, and is tied to the
 * words that say why. Where there is nothing to step, the quantity stands in words.
 */
function LineForm({ line }: { line: LineView }) {
  const { id, title, quantity, stepper } = line
  return (
    <form action={changeBagLine} className={LINE_FORM}>
      <input type="hidden" name="line" value={id} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {stepper ? (
          // The stepper and its words stay together, 12 px apart, as the buy row's.
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div role="group" aria-label={`Quantity of ${title}`} className={stepperFrame}>
              <button
                type="submit"
                name="quantity"
                value={stepper.down ?? quantity}
                aria-label={`Decrease quantity of ${title}`}
                aria-disabled={stepper.down === null || undefined}
                aria-describedby={stepper.down === null ? `quantity-${id}` : undefined}
                className={stepButton}
              >
                <MinusIcon aria-hidden="true" focusable="false" />
              </button>
              <span id={`quantity-${id}`} className="w-8 text-center font-bold tabular-nums">
                <span className="sr-only">Quantity </span>
                {quantity}
              </span>
              <button
                type="submit"
                name="quantity"
                value={stepper.up ?? quantity}
                aria-label={`Increase quantity of ${title}`}
                aria-disabled={stepper.up === null || undefined}
                aria-describedby={stepper.up === null ? stopReason(line) : undefined}
                className={stepButton}
              >
                <PlusIcon aria-hidden="true" focusable="false" />
              </button>
            </div>
            {stepper.note ? (
              // At the stop the words say why, at 500 in kajal, as the buy row's do.
              <p
                id={`note-${id}`}
                className={
                  stepper.up === null ? "text-small font-medium text-kajal" : "text-small text-dust"
                }
              >
                {stepper.note}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-small text-dust">Quantity {quantity}</p>
        )}
        <button
          type="submit"
          name="quantity"
          value={0}
          aria-label={`Remove ${title}`}
          // Its words start on the line's edge when it goes under the stepper.
          className={`${quietLink} -ml-2`}
        >
          <TrashIcon aria-hidden="true" focusable="false" />
          Remove
        </button>
      </div>
    </form>
  )
}

/**
 * One line: its photograph, its name as the way back to the piece with Medusa's sum at the right,
 * the stock line's small form or what changed, and its form.
 */
function Line({ line, fetch }: { line: LineView; fetch: PhotoFetch }) {
  return (
    <li className={LINE}>
      <div className="md:row-span-2">
        {/* The name beside it says what it shows, so its alt is empty, as on a card. */}
        <Photograph
          src={line.photo}
          width={144}
          sizes="(min-width: 64rem) 144px, 64px"
          fetch={fetch}
          look="line"
        />
      </div>
      <div className={WORDS}>
        <div className={NAME_ROW}>
          <div className={NAME_CELL}>
            <h2 className="text-body font-medium text-kajal">
              {line.href ? (
                <Link href={line.href} prefetch={false} className={NAME}>
                  {line.title}
                </Link>
              ) : (
                line.title
              )}
            </h2>
          </div>
          <div className="ml-auto text-right tabular-nums">
            <p className="font-bold">{line.price}</p>
            {line.each || line.stepper ? (
              // Its room is kept while a press can change the quantity, so "₹950 each" arriving
              // after the press moves nothing under it.
              <p className="min-h-[1lh] text-small text-dust">{line.each}</p>
            ) : null}
          </div>
        </div>
        {line.stock ? (
          <div className="mt-3 text-small">
            <p className="flex items-center gap-2 font-bold text-kajal">
              <StockMarkIcon mark={line.stock.mark} />
              {line.stock.lead}
            </p>
          </div>
        ) : null}
        {line.notice ? (
          // A stopped plus names these words as its reason.
          <div id={`notice-${line.id}`} className="mt-3">
            <Notice kind="info">
              <InfoIcon aria-hidden="true" focusable="false" />
              <p>
                <span className="font-bold">{line.notice}</span>
              </p>
            </Notice>
          </div>
        ) : null}
      </div>
      <LineForm line={line} />
    </li>
  )
}

/** The way back to the shop, in a link's look with its arrow. */
function KeepBrowsing({ className }: { className: string }) {
  return (
    <Link href="/shop" className={`${buttonVariants({ variant: "link" })} ${className}`}>
      <ArrowLeftIcon size={20} aria-hidden="true" focusable="false" />
      Keep browsing
    </Link>
  )
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/**
 * The bag page: the count and the way back to the shop, each line with its photograph, its stock
 * and its form (ADR 0083), and beside them from 1,024 px the order summary with Checkout, in view
 * while the lines scroll. Below 768 px the summary's Checkout gives way to the phone's buy bar,
 * which holds the total over its own (ADR 0081).
 */
export default async function BagPage() {
  const bag = await readBag()
  if (!bag || bag.count === 0) return <EmptyBag newest={await readNewest(JUST_IN_ROW)} />
  // Only a bag with pieces asks Medusa what delivering it costs, and for the pieces and their stock.
  const [delivery, lines] = await Promise.all([readDelivery(), readLines(bag)])
  const { rows, total, note } = orderSums(bag.subtotal, delivery)
  // The bar shows what the order comes to: the total, or the subtotal while there is none.
  const due = total ?? rows[0]
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <h1 className="text-h1">Your bag</h1>
        {/* Said again after each change, until slice 49's status region takes it over. */}
        <p className="text-lead text-dust" role="status">
          {pieces(bag.count)}
        </p>
        <KeepBrowsing className="-mr-2 ml-auto max-md:hidden" />
      </div>
      <div className={COLUMNS}>
        <ul role="list" className={LINES}>
          {lines.map((line, index) => (
            <Line key={line.id} line={line} fetch={lineFetch(index)} />
          ))}
        </ul>
        <div className={SUMMARY}>
          <OrderSummary rows={rows} total={total}>
            {note ? <p className="mt-3 text-small">{note}</p> : null}
            <CheckoutLink className={`mt-4 ${rowButton()} max-md:hidden`} />
          </OrderSummary>
          {/* On a phone the way back follows the summary. */}
          <KeepBrowsing className="mt-6 -ml-2 md:hidden" />
        </div>
      </div>
      <BuyBar kind="total">
        <dl className="mb-1 flex min-h-7 flex-wrap items-baseline gap-x-4">
          <dt className="text-small text-dust">{due.label}</dt>
          <dd className="ml-auto text-lead font-bold tabular-nums">{due.amount}</dd>
        </dl>
        <CheckoutLink className={rowButton()} />
      </BuyBar>
    </div>
  )
}
