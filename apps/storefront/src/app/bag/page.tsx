import { formatINR } from "@artisankatha/shared"
import type { Metadata } from "next"
import Link from "next/link"

import type { BagLine } from "@/lib/bag"
import { readBag } from "@/lib/data/bag"
import { pageContainer } from "@/lib/layout"

// A bag belongs to one shopper, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Your bag", robots: { index: false, follow: false } }

// A line's name looks like a card's name: kajal, and underlined under the pointer.
const NAME = "text-kajal no-underline hover:underline"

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

/** One line: the piece's name and how many of it, then Medusa's sum for the line. */
function Line({ line }: { line: BagLine }) {
  return (
    <li className="flex justify-between gap-6 border-b border-jute py-4">
      <div>
        <h2 className="text-body font-medium">
          {line.handle ? (
            <Link href={`/products/${line.handle}`} prefetch={false} className={NAME}>
              {line.title}
            </Link>
          ) : (
            line.title
          )}
        </h2>
        <p className="mt-1 text-small text-dust">Quantity {line.quantity}</p>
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

/** The bag page: each line with its quantity and its sum, then the subtotal. */
export default async function BagPage() {
  const bag = await readBag()
  if (!bag || bag.count === 0) return <EmptyBag />
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">Your bag</h1>
      <p className="mt-3 font-bold">{bag.count === 1 ? "1 piece" : `${bag.count} pieces`}</p>
      <ul role="list" className="mt-8 max-w-measure border-t border-jute">
        {bag.lines.map((line) => (
          <Line key={line.id} line={line} />
        ))}
      </ul>
      <p className="mt-6 flex max-w-measure items-baseline justify-between font-bold">
        <span>Subtotal</span>
        <span className="text-price tabular-nums">{formatINR(bag.subtotal)}</span>
      </p>
    </div>
  )
}
