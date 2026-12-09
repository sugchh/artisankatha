import { formatINR } from "@artisankatha/shared"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { recheckSessionPath } from "@/lib/auth-return-path"
import { pieces } from "@/lib/copy"
import { readCustomer } from "@/lib/data/account"
import { readOrder } from "@/lib/data/order"
import { formatFee } from "@/lib/delivery"
import { pageContainer } from "@/lib/layout"
import type { Order, OrderLine } from "@/lib/order"

type Props = Readonly<{ params: Promise<{ id: string }> }>

// A row of the order's sums: its name at the left, and its amount at the right.
const SUM = "flex flex-wrap items-baseline justify-between gap-x-4 py-3"

// How the sums name the total, by where the order's money stands.
const TOTAL: Readonly<Record<Order["money"], string>> = {
  due: "Pay on delivery",
  paid: "Paid in cash",
  online: "Paid online",
  cancelled: "Total, cancelled",
}

/** What the page says first: that the order is placed, or that it is cancelled. */
function Head({ order }: { order: Order }) {
  const cancelled = order.money === "cancelled"
  return (
    <div>
      {cancelled ? null : (
        <p className="mb-6 w-fit rounded-sm bg-neem-soft p-4 text-neem">
          <span className="font-bold">Order placed.</span> Thank you.
        </p>
      )}
      <h1 className="text-display">Order {order.number}</h1>
      <p className="mt-4 text-lead">
        {cancelled
          ? "This order is cancelled. You owe nothing."
          : `${pieces(order.count)}, ${formatINR(order.total)}.`}
      </p>
    </div>
  )
}

/** One line: the piece and how many of it, then Medusa's sum for the line. */
function Line({ line }: { line: OrderLine }) {
  return (
    <li className="flex items-baseline justify-between gap-6 border-b-1 border-jute py-4">
      <div>
        <h3 className="text-body font-medium">{line.title}</h3>
        <p className="mt-1 text-small text-dust">{pieces(line.quantity)}</p>
      </div>
      <p className="font-bold tabular-nums">{formatINR(line.total)}</p>
    </li>
  )
}

/** The order's sums on khadi: its pieces, their delivery, and the total. */
function Sums({ order }: { order: Order }) {
  const { count, subtotal, delivery, total, money } = order
  return (
    <dl className="divide-y-1 divide-jute rounded-md bg-khadi px-5 py-2">
      <div className={SUM}>
        <dt>{pieces(count)}</dt>
        <dd className="font-bold tabular-nums">{formatINR(subtotal)}</dd>
      </div>
      <div className={SUM}>
        <dt>{delivery.name}</dt>
        <dd className="font-bold tabular-nums">{formatFee(delivery.fee)}</dd>
      </div>
      <div className={`${SUM} font-bold`}>
        <dt>{TOTAL[money]}</dt>
        <dd className="text-price tabular-nums">{formatINR(total)}</dd>
      </div>
    </dl>
  )
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The tab's title: the order's number. A search engine is asked to leave the page out. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  // The page reads the same order. `cache` makes the two reads one request.
  const order = await readOrder(id)
  const title = order ? `Order ${order.number}` : "Page not found"
  return { title, robots: { index: false, follow: false } }
}

/** An order's page: what was ordered, what it costs, where it goes, and how it is paid. */
export default async function OrderPage({ params }: Props) {
  const { id } = await params
  // Two reads that don't wait for each other.
  const [customer, order] = await Promise.all([readCustomer(), readOrder(id)])
  if (!customer) redirect(recheckSessionPath(`/order/confirmed/${encodeURIComponent(id)}`))
  // Another shopper's order and an order that doesn't exist get the same answer.
  if (!order) notFound()
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="flex max-w-measure flex-col gap-10">
        <Head order={order} />
        <div>
          <h2 className="text-h3">What you ordered</h2>
          <ul role="list" className="mt-4 border-t-1 border-jute">
            {order.lines.map((line) => (
              <Line key={line.id} line={line} />
            ))}
          </ul>
        </div>
        <Sums order={order} />
        <div className="grid gap-10 md:grid-cols-2">
          <div>
            <h2 className="text-h3">Delivery</h2>
            <p className="mt-3 wrap-anywhere whitespace-pre-line">{order.address.join("\n")}</p>
          </div>
          {order.payment ? (
            <div>
              <h2 className="text-h3">Payment</h2>
              <p className="mt-3 font-bold">{order.payment}</p>
              {order.money === "due" ? (
                <p>Pay {formatINR(order.total)} in cash when the parcel comes.</p>
              ) : null}
            </div>
          ) : null}
        </div>
        <p>
          <Link href="/shop">Keep browsing the stall</Link>
        </p>
      </div>
    </div>
  )
}
