import {
  PAYMENT_METHOD_NAMES,
  PRICES_INCLUDE_TAXES,
  addressLines,
  formatINR,
  orderNumber,
  wontArrive,
  type OrderViewDTO,
  type OrderViewItemDTO,
} from "@artisankatha/shared"
import { CheckIcon, CircleCheckIcon, MessageCircleIcon } from "lucide-react"
import Link from "next/link"

import { OrderSummary } from "@/components/commerce/order-summary"
import { ChalkAside } from "@/components/editorial/chalk-aside"
import { OrderLinkNote } from "@/components/order/order-note"
import { ContactButtons } from "@/components/order/order-record"
import { OrderTimeline } from "@/components/order/order-timeline"
import { Photograph } from "@/components/piece/photograph"
import { rowButton } from "@/components/ui/button-variants"
import { Notice } from "@/components/ui/notice"
import {
  phoneInset5,
  phoneInset8,
  summaryColumns,
  summaryMainColumn,
  summarySideColumn,
} from "@/lib/layout"
import {
  codCallout,
  everySteps,
  lineWords,
  orderLead,
  orderSums,
  whatHappensNext,
  type CodCallout,
} from "@/lib/order"

// The order as its page shows it (ADR 0101), from the old store's confirmation. The head: "Order
// placed" naming the email the details went to, the account's (ADR 0139), the chalk thanks with no
// name, the order's number as the page's heading in the display role, and the line naming what was
// ordered, how it is paid and when it arrives; from 1,024 px up to three of the pieces' photographs
// lean beside it, the page's one playful moment, still. For cash on delivery, the call's panel
// under the head, haldi-soft before the operator records the phone confirmation and neem-soft after
// it. Then the timeline, and the record: the pieces, with Delivery and Payment under them, and
// while the order can still be cancelled "What happens next", how to ask for a cancellation before
// packing or a return after delivery, with the two ways to write; beside them from 1,024 px, the
// sums with the total named as the order stands and each refund under it, the order note naming
// Your orders and the confirmation email's link (ADR 0145), and the way back to the stall, the
// page's one haldi button. A cancelled order shows neither "Order placed", the thanks and the
// photographs nor the timeline and the call: its line says it is cancelled. Nor does one whose parcel
// comes back (ADR 0206). The email address, one
// long word, breaks rather than widen "Order placed"; without one the notice says "Order placed."
// alone. While the confirmation hasn't gone, as after a crash, it says that the details come soon, and
// for an order that none comes for it claims no email (ADR 0193).

/** The head's photographs turn -5, 3 and -2 degrees, the second a little lower. */
const TILTS = ["-rotate-5", "translate-y-4 rotate-3", "-rotate-2"] as const

/**
 * Up to three of the pieces' photographs, each 4:5 inside its frame, leaning beside the head from
 * 1,024 px.
 */
function Collage({ items }: { items: readonly OrderViewItemDTO[] }) {
  const photos = items.flatMap((item) => (item.image ? [item.image] : [])).slice(0, TILTS.length)
  if (photos.length === 0) return null
  // The pieces' own photographs, named in the list below, so a screen reader passes these by. A
  // phone never shows them, so they wait until they near the screen, which a hidden one never does.
  return (
    <div aria-hidden="true" className="hidden shrink-0 pb-4 lg:flex">
      {photos.map((photo, index) => (
        <span
          key={index}
          className={`block h-[188px] w-[152px] shrink-0 overflow-hidden rounded-tile border-4 border-cotton bg-khadi ${index > 0 ? "-ml-6" : ""} ${TILTS[index]}`}
        >
          <Photograph src={photo.url} width={144} fetch="lazy" look="fill" />
        </span>
      ))}
    </div>
  )
}

/** A piece's title, the way back to its page while the stall shows it. */
function LineTitle({ item }: { item: OrderViewItemDTO }) {
  return (
    <p className="text-body font-medium wrap-break-word text-kajal">
      {item.handle ? (
        <Link
          href={{ pathname: `/products/${item.handle}` }}
          className="text-kajal no-underline hover:underline"
        >
          {item.title}
        </Link>
      ) : (
        item.title
      )}
    </p>
  )
}

/**
 * The pieces: each photograph beside its words, the title with its count and what is included,
 * and the amount at the right. With the text enlarged the words go under the photograph when they
 * can't have 8rem beside it, and the amount under them, still at the right, when they can't have
 * 5rem beside it.
 */
function OrderLines({ items }: { items: readonly OrderViewItemDTO[] }) {
  return (
    <ul role="list" className="mt-4 flex flex-col gap-4">
      {items.map((item, index) => (
        <li key={index} className="flex flex-wrap items-center gap-4">
          <span className="shrink-0">
            <Photograph
              src={item.image?.url ?? null}
              alt={item.image?.alt}
              width={64}
              fetch="lazy"
              look="thumbnail"
            />
          </span>
          <div className="flex min-w-0 grow basis-32 flex-wrap items-center gap-x-4">
            <div className="min-w-0 grow basis-20">
              <LineTitle item={item} />
              <p className="mt-1 text-small wrap-break-word text-dust">{lineWords(item)}</p>
            </div>
            <p className="ml-auto font-bold tabular-nums">{formatINR(item.total_paise)}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * Delivery beside Payment from 768 px: where the parcel goes, and how it is paid. The head and the
 * timeline give the days, and the sums the amount, so each block says only what is its own.
 */
function DeliveryAndPayment({ order }: { order: OrderViewDTO }) {
  return (
    <div className="mt-12 grid gap-8 md:grid-cols-2">
      <div>
        <h2 className="text-h3 text-kajal">Delivery</h2>
        <address className="mt-3 text-body text-kajal not-italic wrap-anywhere">
          {addressLines(order.address).map((line, index) => (
            <span key={index} className="block">
              {line}
            </span>
          ))}
        </address>
      </div>
      <div>
        <h2 className="text-h3 text-kajal">Payment</h2>
        <p className="mt-3 text-body text-kajal">{PAYMENT_METHOD_NAMES[order.payment_method]}.</p>
      </div>
    </div>
  )
}

/**
 * The sums, the total named as the order stands, each refund under it, what is owed, and last that
 * the prices include taxes (ADR 0117).
 */
function OrderSums({ order }: { order: OrderViewDTO }) {
  const { rows, total, refunds, owed } = orderSums(order)
  return (
    <OrderSummary rows={rows} total={total} refunds={refunds}>
      {owed ? <p className="mt-3 text-small text-dust">{owed}</p> : null}
      <p className="mt-3 text-small text-dust">{PRICES_INCLUDE_TAXES}</p>
    </OrderSummary>
  )
}

/** What happens next, its lines from lib/order.ts, and the two ways to write about the order. */
function WhatHappensNext({ lines, displayId }: { lines: readonly string[]; displayId: number }) {
  return (
    <div className="mt-12">
      <h2 className="text-h3 text-kajal">What happens next</h2>
      <div className="mt-3 flex max-w-measure flex-col gap-3 text-body text-kajal">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <ContactButtons displayId={displayId} />
    </div>
  )
}

/** The cash-on-delivery panel: the call to come, or thanks once the operator records it. */
function CodPanel({ callout }: { callout: CodCallout }) {
  if (callout.confirmed) {
    return (
      <div
        className={`flex max-w-measure flex-wrap items-start gap-3 rounded-tile bg-neem-soft p-5 text-body text-neem ${phoneInset5}`}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-pill bg-neem text-cotton">
          <CheckIcon size={16} aria-hidden="true" focusable="false" />
        </span>
        <p className="min-w-0 grow basis-28 pt-1">
          <span className="block font-bold">{callout.title}</span>
          {callout.body}
        </p>
      </div>
    )
  }
  return (
    <section
      aria-labelledby="cod-call-heading"
      className={`max-w-measure rounded-tile bg-haldi-soft p-5 text-kajal ${phoneInset5}`}
    >
      <div className="flex items-center gap-3">
        <MessageCircleIcon size={24} aria-hidden="true" focusable="false" className="shrink-0" />
        <h2 id="cod-call-heading" className="text-h3">
          {callout.title}
        </h2>
      </div>
      <p className="mt-3 text-body">{callout.body}</p>
    </section>
  )
}

export function OrderDetail({
  order,
  email,
}: {
  order: OrderViewDTO
  /** Where the order's confirmation went: the account's email, or null when it can't be read. */
  email: string | null
}) {
  const callout = codCallout(order)
  const steps = everySteps(order)
  const next = whatHappensNext(order)
  const over = wontArrive(order.stage)
  return (
    <>
      <div className="flex flex-col gap-8">
        <div className="lg:flex lg:items-end lg:gap-12">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {over ? null : (
              <>
                <div className="w-fit max-w-full">
                  <Notice kind="success">
                    <CircleCheckIcon size={20} aria-hidden="true" focusable="false" />
                    {email && order.confirmation === "soon" ? (
                      <p>
                        <span className="font-bold">Order placed.</span> We&apos;ll email the
                        details to <span className="wrap-anywhere">{email}</span> soon.
                      </p>
                    ) : email && !order.confirmation ? (
                      <p>
                        <span className="font-bold">Order placed.</span> We&apos;ve emailed the
                        details to <span className="wrap-anywhere">{email}</span>.
                      </p>
                    ) : (
                      <p className="font-bold">Order placed.</p>
                    )}
                  </Notice>
                </div>
                <div className="pt-3">
                  <ChalkAside state="confirmation" />
                </div>
              </>
            )}
            <h1 className="text-display text-kajal">Order {orderNumber(order.display_id)}</h1>
            <p className="max-w-measure text-lead text-kajal">{orderLead(order)}</p>
          </div>
          {over ? null : <Collage items={order.items} />}
        </div>
        {callout ? <CodPanel callout={callout} /> : null}
        {steps ? <OrderTimeline steps={steps} label="Your order's progress" /> : null}
      </div>

      <div className={`${summaryColumns} mt-12`}>
        <div className={summaryMainColumn}>
          <h2 className="text-h3 text-kajal">What you ordered</h2>
          <OrderLines items={order.items} />
          <DeliveryAndPayment order={order} />
          {next ? <WhatHappensNext lines={next} displayId={order.display_id} /> : null}
        </div>
        <div className={`${summarySideColumn} flex flex-col gap-4`}>
          <OrderSums order={order} />
          <OrderLinkNote on="confirmation" />
          <Link href={{ pathname: "/shop" }} className={`${rowButton("primary")} ${phoneInset8}`}>
            Keep browsing the stall
          </Link>
        </div>
      </div>
    </>
  )
}
