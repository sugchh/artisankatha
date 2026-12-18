import { ArrowLeftIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { AccountShell } from "@/components/account/account-shell"
import { OrderView, OrderViewSkeleton } from "@/components/order/order-view-page"
import { flushLink } from "@/components/ui/button-variants"
import { readAccountOrder, readForAccount } from "@/lib/data/account"
import { invoiceFailedIn } from "@/lib/order"

// One of the account's orders (ADR 0136): "All orders" back to the list, then the order's page,
// read at request time through the account's order route. Its Download invoice opens the route
// handler under the page's address, app/account/orders/[id]/invoice, which streams the invoice's
// PDF from the backend (ADR 0140), and comes back here with `invoice=failed` in the address when the
// backend couldn't serve it; a delivered piece's review comes with slice 73. An order that isn't
// the account's own, or an id that names none, is the not-found page; a visitor who isn't signed in
// goes to Sign in and comes back. The address is read at request time with the order, inside the
// Suspense boundary, so the frame stays in the static shell.

type Params = Promise<{ id: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

export function AccountOrderPage({
  params,
  searchParams,
}: Readonly<{ params: Params; searchParams: SearchParams }>) {
  return (
    <AccountShell current="orders" within>
      <Link href="/account" className={`${flushLink} xl:mt-6`}>
        <ArrowLeftIcon aria-hidden="true" focusable="false" />
        All orders
      </Link>
      <div className="mt-4">
        <Suspense fallback={<OrderViewSkeleton />}>
          <AccountOrder params={params} searchParams={searchParams} />
        </Suspense>
      </div>
    </AccountShell>
  )
}

/** The request-time order: exported for the component test, which calls it as the server does. */
export async function AccountOrder({
  params,
  searchParams,
}: Readonly<{ params: Params; searchParams: SearchParams }>) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  const here = `/account/orders/${encodeURIComponent(id)}`
  const order = await readForAccount(here, (session) => readAccountOrder(session, id))
  if (!order) notFound()
  return (
    <OrderView
      order={order}
      invoiceHref={`${here}/invoice`}
      invoiceFailed={invoiceFailedIn(query)}
    />
  )
}
