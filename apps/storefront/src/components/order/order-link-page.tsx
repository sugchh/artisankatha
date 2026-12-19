import type { SearchParams } from "@artisankatha/shared"
import Link from "next/link"
import { Suspense } from "react"

import { HELP_AND_CONTACT, YOUR_ORDERS } from "@/components/layout/navigation"
import { OrderLinkNote } from "@/components/order/order-note"
import { OrderView, OrderViewSkeleton } from "@/components/order/order-view-page"
import { flushLink } from "@/components/ui/button-variants"
import { readOrderViewFromCookie } from "@/lib/data/order"
import { pageFrame } from "@/lib/layout"
import { ORDER_LINK_INVOICE, ORDER_LINK_RUN_OUT, invoiceFailedIn } from "@/lib/order"

// The order link's page (ADR 0145): what a shopper sees from the link in their order emails, signed
// in or not, once /order/[token] has moved the link's token into the order cookie. One section read
// at request time draws the order from that cookie, behind the order view's skeleton in the static
// shell, since only the order can give its number: the order view with the link's note, its
// Download invoice through the same cookie. Without the cookie (the link's day has passed, or it
// was opened in another browser) the page says where to find the order, the newest email's link or
// Your orders, and nothing typed into the address grants anything.

export function OrderViewPage({ searchParams }: Readonly<{ searchParams: Promise<SearchParams> }>) {
  return (
    <div className={pageFrame}>
      <Suspense fallback={<OrderViewSkeleton />}>
        <OrderViewContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

/** The page's content: exported for the component test, which calls it as the server does. */
export async function OrderViewContent({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const [order, query] = await Promise.all([readOrderViewFromCookie(), searchParams])
  if (!order) {
    return (
      <div className="lg:pt-6">
        <h1 className="text-h1 text-kajal">Your order</h1>
        <p className="mt-6 max-w-measure text-body text-kajal">{ORDER_LINK_RUN_OUT}</p>
        <div className="mt-6 flex flex-wrap gap-x-8 gap-y-2">
          <Link href={YOUR_ORDERS.href} className={flushLink}>
            {YOUR_ORDERS.label}
          </Link>
          <Link href={HELP_AND_CONTACT.href} className={flushLink}>
            {HELP_AND_CONTACT.label}
          </Link>
        </div>
      </div>
    )
  }
  return (
    <OrderView
      order={order}
      invoiceHref={ORDER_LINK_INVOICE}
      invoiceFailed={invoiceFailedIn(query)}
      note={<OrderLinkNote on="link" />}
    />
  )
}
