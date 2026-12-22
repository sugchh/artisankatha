import {
  BUSINESS,
  PRICES_INCLUDE_TAXES,
  addressLines,
  formatINR,
  orderNumber,
  type OrderViewDTO,
  type OrderViewItemDTO,
} from "@artisankatha/shared"
import { CircleAlertIcon, MailIcon, MessageCircleIcon } from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"

import { FocusedNotice } from "@/components/feedback/focused-notice"
import { Photograph } from "@/components/piece/photograph"
import { buttonVariants, formButton } from "@/components/ui/button-variants"
import { phoneInset5, phoneInset6 } from "@/lib/layout"
import {
  deliveryDateNote,
  invoiceWords,
  orderLineWords,
  orderSums,
  orderWhatsAppHref,
} from "@/lib/order"
import { cn } from "@/lib/utils"

// The record of an order (DESIGN.md "An order's page"; ADR 0136): the parts an order's page sets
// under its next step, on the account and through the order link (ADR 0145). A heading of the
// record; each piece's 64 by 80 photograph pinned beside its title, the amount at the title's
// right; Delivery, Payment and Invoice as three small cards; and the two ways to write, WhatsApp
// and Email, the order's number filled in. With the text enlarged a piece's words go under its
// photograph when they can't have 8rem beside it, and its amount under the title, still at the
// right, when the title can't have 5rem; the cards go one under another when each can't have
// 13.5rem; a card's side padding on a phone stays near its share of the screen.

/** A heading of the record; `id` names a section by it. */
export function RecordHeading({ id, children }: Readonly<{ id?: string; children: string }>) {
  return (
    <h2 id={id} className="text-h3 text-kajal">
      {children}
    </h2>
  )
}

/** A piece's title, the way back to its page while the stall shows it. */
function LineTitle({ item }: Readonly<{ item: OrderViewItemDTO }>) {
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
 * One piece of the order: its photograph pinned to the top beside its title, the amount at the
 * title's right on its baseline, and under them its count and what is included, without the
 * listing's "not included" notes.
 */
function OrderLine({ item }: Readonly<{ item: OrderViewItemDTO }>) {
  return (
    <li className="flex flex-wrap items-start gap-4">
      <span className="shrink-0">
        <Photograph
          src={item.image?.url ?? null}
          alt={item.image?.alt}
          width={64}
          fetch="lazy"
          look="thumbnail"
        />
      </span>
      <div className="min-w-0 grow basis-32">
        <div className="flex flex-wrap items-baseline gap-x-4">
          <div className="min-w-0 grow basis-20">
            <LineTitle item={item} />
          </div>
          <span className="ml-auto text-body font-bold text-kajal tabular-nums">
            {formatINR(item.total_paise)}
          </span>
        </div>
        <p className="mt-1 text-small wrap-break-word text-dust">{orderLineWords(item)}</p>
      </div>
    </li>
  )
}

export function OrderLines({ items }: Readonly<{ items: readonly OrderViewItemDTO[] }>) {
  return (
    <ul role="list" className="mt-4 flex flex-col gap-4">
      {items.map((item, index) => (
        <OrderLine key={index} item={item} />
      ))}
    </ul>
  )
}

/** One of the record's three small cards: a section named by its heading, in a jute edge. */
function RecordCard({
  id,
  title,
  children,
}: Readonly<{ id: string; title: string; children: ReactNode }>) {
  return (
    <section
      aria-labelledby={id}
      className={`min-w-0 rounded-md border border-jute p-5 ${phoneInset5}`}
    >
      <RecordHeading id={id}>{title}</RecordHeading>
      {children}
    </section>
  )
}

// The Payment card's sums, in the words `orderSums` gives, so the card and the confirmation's
// summary never disagree. The markup is the card's own: no rules, no bold amounts.
const SUM_ROW = "flex flex-wrap items-baseline gap-x-4"

/**
 * Delivery, Payment and Invoice, three small cards three across while each has 13.5rem: side by
 * side from 768 px at the default size, one under another below. Delivery holds the address, under
 * when its days will come while a placed order has no promise; Payment the sums and the total,
 * named as the order stands, with each refund on its own line under it and the tax note; Invoice,
 * once issued, its number and day with Download invoice, and until then when it comes, or why a
 * cancelled order has none. After a download the backend failed to serve, an issued invoice's card
 * says so over Download invoice, which tries again.
 */
export function OrderCards({
  order,
  invoiceHref,
  invoiceFailed,
}: Readonly<{ order: OrderViewDTO; invoiceHref: string; invoiceFailed: boolean }>) {
  const invoice = invoiceWords(order)
  const sums = orderSums(order)
  const note = deliveryDateNote(order)
  return (
    <div className="grid gap-4 md:grid-cols-[repeat(auto-fit,minmax(13.5rem,1fr))]">
      <RecordCard id="order-delivery" title="Delivery">
        {note ? <p className="mt-3 text-body text-kajal">{note}</p> : null}
        <address className="mt-3 text-body break-words text-kajal not-italic">
          {addressLines(order.address).map((line, index) => (
            <span key={index} className="block">
              {line}
            </span>
          ))}
        </address>
      </RecordCard>
      <RecordCard id="order-payment" title="Payment">
        <dl className="mt-3 flex flex-col gap-1 text-body text-kajal">
          {sums.rows.map((row) => (
            <div key={row.label} className={SUM_ROW}>
              <dt>{row.label}</dt>
              <dd className="ml-auto tabular-nums">{row.amount}</dd>
            </div>
          ))}
          <div className={`mt-1 font-bold ${SUM_ROW}`}>
            <dt>{sums.total.label}</dt>
            <dd className="ml-auto tabular-nums">{sums.total.amount}</dd>
          </div>
          {sums.refunds.map((row, index) => (
            <div key={index} className={SUM_ROW}>
              <dt>{row.label}</dt>
              <dd className="ml-auto tabular-nums">{row.amount}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-small text-dust">{PRICES_INCLUDE_TAXES}</p>
      </RecordCard>
      <RecordCard id="order-invoice" title="Invoice">
        <p className="mt-3 text-small text-dust">{invoice.line}</p>
        {invoice.issued ? (
          <div className="mt-4 flex flex-col gap-4">
            {invoiceFailed ? <InvoiceFailed /> : null}
            <a href={invoiceHref} className={`${formButton("outline")} ${phoneInset6}`}>
              Download invoice
            </a>
          </div>
        ) : null}
      </RecordCard>
    </div>
  )
}

/**
 * The Invoice card's error notice after a failed download, at Small: an alert that takes the focus
 * as the page lands, so it is heard and comes into view below the fold.
 */
function InvoiceFailed() {
  return (
    <FocusedNotice kind="danger" size="small">
      <CircleAlertIcon aria-hidden="true" focusable="false" />
      <p className="min-w-0 grow basis-32">
        <span className="block font-bold">We couldn&apos;t get your invoice</span>{" "}
        <span className="block">Try again in a minute.</span>
      </p>
    </FocusedNotice>
  )
}

const CONTACT_BUTTON = cn(
  buttonVariants({ variant: "outline" }),
  "shrink max-md:flex-wrap",
  phoneInset6
)

/** The two ways to write about the order, its number filled in: WhatsApp, then Email. */
export function ContactButtons({ displayId }: Readonly<{ displayId: number }>) {
  const subject = encodeURIComponent(`Order ${orderNumber(displayId)}`)
  const mail = `mailto:${BUSINESS.support.email}?subject=${subject}`
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <a href={orderWhatsAppHref(displayId)} className={CONTACT_BUTTON}>
        <MessageCircleIcon aria-hidden="true" focusable="false" />
        WhatsApp us
      </a>
      <a href={mail} className={CONTACT_BUTTON}>
        <MailIcon aria-hidden="true" focusable="false" />
        Email us
      </a>
    </div>
  )
}
