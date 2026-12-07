import { formatINR } from "@artisankatha/shared"
import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { BuyBar } from "@/components/commerce/buy-bar"
import { CheckoutLink } from "@/components/commerce/checkout-link"
import { OrderSummary } from "@/components/commerce/order-summary"
import {
  buttonVariants,
  rowButton,
  stepButton,
  stepperFrame,
} from "@/components/ui/button-variants"
import { changeBagLine } from "@/lib/actions/bag"
import { MAX_QUANTITY, type BagLine } from "@/lib/bag"
import { pieces } from "@/lib/copy"
import { readBag } from "@/lib/data/bag"
import { readDelivery } from "@/lib/data/delivery"
import { orderSums } from "@/lib/delivery"
import { pageContainer } from "@/lib/layout"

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
const LINES =
  "max-w-measure border-t-1 border-jute lg:max-w-full lg:min-w-0 lg:flex-[0_1_max(700%/12-0.625rem,(17rem-100%/3)*999)]"
const SUMMARY = "mt-10 max-w-measure lg:mt-0 lg:max-w-none lg:min-w-0 lg:flex-1"
// A line's name looks like a card's name: kajal, and underlined under the pointer.
const NAME = "text-kajal no-underline hover:underline"
// Remove: a quiet button that looks like a link, 44 px tall.
const REMOVE =
  "min-h-11 px-2 text-small font-medium text-dust underline decoration-1 underline-offset-4 hover:text-kajal"

/** What a shopper with nothing in the bag sees: one sentence, and the way to the shop. */
function EmptyBag() {
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">Your bag is empty</h1>
      <p className="mt-4 max-w-measure text-lead">
        Anything you add waits here while you look around.
      </p>
      <p className="mt-8">
        <Link href="/shop">See all pieces</Link>
      </p>
    </div>
  )
}

/** A line's form: minus, plus and Remove. Each button names the quantity that a press asks for. */
function LineForm({ line }: { line: BagLine }) {
  const { id, title, quantity } = line
  const least = quantity <= 1
  const most = quantity >= MAX_QUANTITY
  return (
    <form
      action={changeBagLine}
      aria-labelledby={`name-${id}`}
      className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2"
    >
      <input type="hidden" name="line" value={id} />
      <div className={stepperFrame}>
        <button
          type="submit"
          name="quantity"
          value={least ? quantity : quantity - 1}
          aria-label={`Decrease quantity of ${title}`}
          aria-disabled={least || undefined}
          className={stepButton}
        >
          −
        </button>
        <span className="w-8 text-center font-bold tabular-nums">
          <span className="sr-only">Quantity </span>
          {quantity}
        </span>
        <button
          type="submit"
          name="quantity"
          value={most ? quantity : quantity + 1}
          aria-label={`Increase quantity of ${title}`}
          aria-disabled={most || undefined}
          className={stepButton}
        >
          +
        </button>
      </div>
      <button
        type="submit"
        name="quantity"
        value={0}
        aria-label={`Remove ${title}`}
        className={REMOVE}
      >
        Remove
      </button>
    </form>
  )
}

/** One line: the piece's name and its form, then Medusa's sum for the line. */
function Line({ line }: { line: BagLine }) {
  return (
    <li className="flex justify-between gap-6 border-b-1 border-jute py-4">
      <div>
        <h2 id={`name-${line.id}`} className="text-body font-medium">
          {line.handle ? (
            <Link href={`/products/${line.handle}`} prefetch={false} className={NAME}>
              {line.title}
            </Link>
          ) : (
            line.title
          )}
        </h2>
        <LineForm line={line} />
      </div>
      <div className="text-right tabular-nums">
        <p className="font-bold">{formatINR(line.total)}</p>
        {line.quantity > 1 ? (
          <p className="mt-1 text-small text-dust">{formatINR(line.unitPrice)} each</p>
        ) : null}
      </div>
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
 * The bag page: the count and the way back to the shop, each line with its form and its sum, and
 * beside them from 1,024 px the order summary with Checkout. Below 768 px the summary's Checkout
 * gives way to the phone's buy bar, which holds the total over its own (ADR 0081).
 */
export default async function BagPage() {
  const bag = await readBag()
  if (!bag || bag.count === 0) return <EmptyBag />
  // Only a bag with pieces asks Medusa what delivering it costs.
  const { rows, total, note } = orderSums(bag.subtotal, await readDelivery())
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
          {bag.lines.map((line) => (
            <Line key={line.id} line={line} />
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
