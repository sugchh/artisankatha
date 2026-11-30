import { formatINR } from "@artisankatha/shared"
import type { Metadata } from "next"
import Link from "next/link"

import { rowButton, stepButton, stepperFrame } from "@/components/ui/button-variants"
import { changeBagLine } from "@/lib/actions/bag"
import { MAX_QUANTITY, type BagLine } from "@/lib/bag"
import { pieces } from "@/lib/copy"
import { readBag } from "@/lib/data/bag"
import { pageContainer } from "@/lib/layout"

// A bag belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Your bag", robots: { index: false, follow: false } }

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

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The bag page: each line with its form and its sum, the subtotal, and the way to check out. */
export default async function BagPage() {
  const bag = await readBag()
  if (!bag || bag.count === 0) return <EmptyBag />
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">Your bag</h1>
      <p role="status" className="mt-3 font-bold">
        {pieces(bag.count)}
      </p>
      <ul role="list" className="mt-8 max-w-measure border-t-1 border-jute">
        {bag.lines.map((line) => (
          <Line key={line.id} line={line} />
        ))}
      </ul>
      <p className="mt-6 flex max-w-measure items-baseline justify-between font-bold">
        <span>Subtotal</span>
        <span className="text-price tabular-nums">{formatINR(bag.subtotal)}</span>
      </p>
      <p className="mt-8 max-w-measure">
        <Link href="/checkout" prefetch={false} className={rowButton()}>
          Check out
        </Link>
      </p>
    </div>
  )
}
