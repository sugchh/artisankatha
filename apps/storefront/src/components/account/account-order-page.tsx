import { ArrowLeftIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { AccountShell } from "@/components/account/account-shell"
import { OrderView, OrderViewSkeleton } from "@/components/order/order-view-page"
import { flushLink } from "@/components/ui/button-variants"
import { readAccountOrder, readForAccount } from "@/lib/data/account"

// One of the account's orders (ADR 0136): "All orders" back to the list, then the order's page,
// read at request time through the account's order route. Its invoice comes with slice 64, and a
// delivered piece's review with slice 73. An order that isn't the account's own, or an id that
// names none, is the not-found page; a visitor who isn't signed in goes to Sign in and comes back.

export function AccountOrderPage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  return (
    <AccountShell current="orders" within>
      <Link href="/account" className={`${flushLink} xl:mt-6`}>
        <ArrowLeftIcon aria-hidden="true" focusable="false" />
        All orders
      </Link>
      <div className="mt-4">
        <Suspense fallback={<OrderViewSkeleton />}>
          <AccountOrder params={params} />
        </Suspense>
      </div>
    </AccountShell>
  )
}

/** The request-time order: exported for the component test, which calls it as the server does. */
export async function AccountOrder({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params
  const here = `/account/orders/${encodeURIComponent(id)}`
  const order = await readForAccount(here, (session) => readAccountOrder(session, id))
  if (!order) notFound()
  return <OrderView order={order} invoiceHref={`${here}/invoice`} />
}
