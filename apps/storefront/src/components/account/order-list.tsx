import { orderNumber } from "@artisankatha/shared"
import { ChevronRightIcon } from "lucide-react"
import Link from "next/link"

import { StageIcon } from "@/components/order/stage-icon"
import { Photograph } from "@/components/piece/photograph"
import { cardLink } from "@/components/ui/button-variants"
import type { AccountOrder, UnreadOrder } from "@/lib/data/account"
import { card, phoneInset5 } from "@/lib/layout"
import { orderRowWords } from "@/lib/order"

// Your orders as even cards (DESIGN.md "The account's orders"): newest first, each order one
// jute-edged card on cotton, the same at every stage and width. In one row the photo slot pinned
// to the card's top, the words in one column, and a chevron centred on the card. The words: "Order
// 1042" with its pieces and total beside it, the stage's icon with where it stands, and its first
// piece with how many more and the day it was placed. The order's number is the card's one link,
// stretched over the card, so the card is one tab stop and one target, its ring round the card.
// "Download invoice" is the order page's alone. With the text enlarged, as an order page's lines
// do, the photo slot, the chevron and a phone's side padding keep their px sizes, and the words go
// under the photo slot when they can't have 8rem beside it, the chevron still at the card's right.
// An order that can't be shown keeps its place among the others: a card with its number and what to do
// about it, with no page to open (ADR 0194).

/**
 * The order's one photograph: its first piece that has one, decorative since the words name the
 * piece, or an empty well, so every card keeps the slot.
 */
function Photo({ order }: Readonly<{ order: AccountOrder["order"] }>) {
  const image = order.items.find((item) => item.image)?.image
  return (
    <span className="block aspect-piece w-[64px] shrink-0 overflow-hidden rounded-thumb bg-khadi md:w-[72px]">
      {image ? (
        <Photograph
          src={image.url}
          width={72}
          sizes="(min-width: 48rem) 72px, 64px"
          fetch="lazy"
          look="fill"
        />
      ) : null}
    </span>
  )
}

/** An order that the store can't show just now: its number, which a message about it needs. */
function UnreadCard({ display_id }: Readonly<Pick<UnreadOrder, "display_id">>) {
  return (
    <div className="flex min-w-0 flex-col gap-1 break-words">
      <h2 className="text-h3 text-kajal">Order {orderNumber(display_id)}</h2>
      <p className="text-small text-dust">
        We can&apos;t show this order just now. Message us with its number, and we&apos;ll help.
      </p>
    </div>
  )
}

/** One order's card: what it shows, and the way to its page. */
function OrderCard({ id, order }: AccountOrder) {
  const words = orderRowWords(order)
  return (
    <>
      <div className="flex min-w-0 grow flex-wrap items-start gap-4 md:gap-6">
        <Photo order={order} />
        <div className="flex min-w-0 grow basis-32 flex-col gap-1 break-words">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="min-w-0 text-h3 text-kajal">
              <Link href={`/account/orders/${id}`} className={cardLink}>
                Order {orderNumber(order.display_id)}
              </Link>
            </h2>
            <p className="text-small text-dust">{words.count}</p>
          </div>
          <p className="flex items-start gap-2 text-body font-medium text-kajal [&_svg]:mt-0.5 [&_svg]:shrink-0">
            <StageIcon icon={words.icon} />
            <span className="min-w-0">{words.standing}</span>
          </p>
          <p className="text-small text-dust">{words.first}</p>
        </div>
      </div>
      <ChevronRightIcon
        size={20}
        className="size-[20px] shrink-0 text-dust"
        aria-hidden="true"
        focusable="false"
      />
    </>
  )
}

/** The page's cards in one order, the newest first: an order's number grows with each order placed. */
function inPlace(orders: readonly AccountOrder[], unread: readonly UnreadOrder[]) {
  const rows: (AccountOrder | UnreadOrder)[] = [...orders]
  for (const one of unread) {
    const older = rows.findIndex(
      (row) => ("order" in row ? row.order.display_id : row.display_id) < one.display_id
    )
    rows.splice(older < 0 ? rows.length : older, 0, one)
  }
  return rows
}

export function OrderList({
  orders,
  unread,
}: Readonly<{ orders: readonly AccountOrder[]; unread: readonly UnreadOrder[] }>) {
  return (
    <ol className="flex flex-col gap-3">
      {inPlace(orders, unread).map((row) => (
        <li
          key={row.id}
          className={`${card} ${phoneInset5} relative flex items-center gap-4 md:gap-6`}
        >
          {"order" in row ? <OrderCard {...row} /> : <UnreadCard {...row} />}
        </li>
      ))}
    </ol>
  )
}
