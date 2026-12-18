import { redirect } from "next/navigation"
import { Suspense } from "react"

import Link from "next/link"

import { OrderDetail } from "@/components/order/order-detail"
import { rowButton } from "@/components/ui/button-variants"
import { Skeleton, SkeletonLine } from "@/components/ui/skeleton"
import { recheckSessionPath } from "@/lib/auth-return-path"
import { readAccountEmail } from "@/lib/data/account"
import { SIGNED_OUT, readOrderView } from "@/lib/data/order"
import { pageContainer, summaryColumns, summaryMainColumn, summarySideColumn } from "@/lib/layout"

// An order's page (ADR 0101): one section read at request time, behind a skeleton of the page in
// its static shell, so the page answers at once and the order streams in. Its heading is the
// order's number, which only the order can give, so the heading streams in with it. Without a
// session the backend accepts, Sign in looks at the session again and comes back here (ADR 0094).
// An id that isn't an order of the signed-in account says so under "Your order", whether another
// account placed it or no order has it. The order's confirmation went to the account's email
// (ADR 0139), which the head names, from the account read the header makes when the page loads,
// which React's cache shares in the render, so the page asks Medusa nothing more for it.

export function ConfirmationPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className={`${pageContainer} py-12`}>
      <Suspense fallback={<ConfirmationSkeleton />}>
        <ConfirmationContent params={params} />
      </Suspense>
    </div>
  )
}

/** The page's content: exported for the component test, which calls it as the server does. */
export async function ConfirmationContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [order, email] = await Promise.all([readOrderView(id), readAccountEmail()])
  if (order === SIGNED_OUT)
    redirect(recheckSessionPath(`/order/confirmed/${encodeURIComponent(id)}`))
  if (!order) {
    return (
      <div>
        <h1 className="text-h1 text-kajal">Your order</h1>
        <p className="mt-6 max-w-measure text-body text-kajal">
          This order isn&apos;t in the account you&apos;re signed in to. If you placed it from
          another account, sign in with that one to see it.
        </p>
        <Link href={{ pathname: "/shop" }} className={`mt-8 w-fit ${rowButton("primary")}`}>
          Keep browsing the stall
        </Link>
      </div>
    )
  }
  return <OrderDetail order={order} email={email} />
}

/** The page's shape while the order is read: the head, the timeline's band, and the record's two columns. */
function ConfirmationSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading your order</span>
      {/* "Order placed" with the address takes two lines below 768 px, and one from it. */}
      <Skeleton className="h-[85px] w-full max-w-full rounded-sm md:h-15 md:w-[34rem]" />
      <SkeletonLine text="text-chalk" width="w-36" className="mt-7" />
      <SkeletonLine text="text-display" width="w-72" height="h-[0.8em]" className="mt-4" />
      <SkeletonLine text="text-lead" width="w-full max-w-measure" className="mt-4" />
      {/* The line under the number takes two lines until 1,440 px. */}
      <SkeletonLine text="text-lead" width="w-2/3" className="xl:hidden" />
      <Skeleton className="mt-8 h-59 w-full md:h-40 md:rounded-lg lg:h-36" />
      <div className={`${summaryColumns} mt-12`}>
        <div className={summaryMainColumn}>
          <SkeletonLine text="text-h3" width="w-56" />
          <div className="mt-4 flex items-center gap-4">
            <Skeleton className="h-20 w-16 shrink-0 rounded-thumb" />
            <div className="grow">
              <SkeletonLine text="text-body" width="w-48" />
              <SkeletonLine text="text-small" width="w-20" className="mt-1" />
            </div>
          </div>
        </div>
        <div className={summarySideColumn}>
          <Skeleton className="h-62 w-full rounded-md" />
          <Skeleton className="mt-4 h-13 w-full rounded-pill" />
        </div>
      </div>
    </div>
  )
}
