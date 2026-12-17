import { AccountOrdersQuery, BUSINESS, whatsAppHref } from "@artisankatha/shared"
import Link from "next/link"
import { Suspense } from "react"

import { AccountShell } from "@/components/account/account-shell"
import { OrderList } from "@/components/account/order-list"
import { EmptyState } from "@/components/feedback/empty-state"
import { buttonVariants } from "@/components/ui/button-variants"
import { Skeleton } from "@/components/ui/skeleton"
import { readAccountOrders, readForAccount } from "@/lib/data/account"
import { firstValue } from "@/lib/register-form"

// Your orders (DESIGN.md "The account's orders"; ADR 0136): "Your orders" in the static shell,
// then, at request time, the account's orders ten at a time, newest first, with "Show older
// orders", a plain link to the next ten, and how to ask about one. That line comes with the orders,
// so nothing waits under a list whose length the shell can't know. A visitor who isn't signed in,
// or whose session the backend no longer takes, goes to Sign in and comes back here. An account
// with no orders yet is pointed at the stall.

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * The page number the query asks for, counted from 1, by the route's own rule; anything else is the
 * first.
 */
function pageOf(value: string | string[] | undefined): number {
  const query = AccountOrdersQuery.safeParse({ page: firstValue(value) })
  return query.success ? query.data.page : 1
}

export function AccountOrdersPage({ searchParams }: Readonly<{ searchParams: SearchParams }>) {
  return (
    <AccountShell current="orders">
      <div className="flex flex-col gap-8 xl:pt-6">
        <h1 className="text-h1 text-kajal">Your orders</h1>
        <Suspense fallback={<OrdersSkeleton />}>
          <AccountOrders searchParams={searchParams} />
        </Suspense>
      </div>
    </AccountShell>
  )
}

/** How to ask about an order, 32 px under the orders or the empty state. */
function OrderQuestions() {
  const { support } = BUSINESS
  return (
    <p className="max-w-measure text-small text-dust">
      Questions about an order? <a href={whatsAppHref(support.whatsapp)}>Message us on WhatsApp</a>{" "}
      or <a href={`mailto:${support.email}`}>email us</a> with its number.
    </p>
  )
}

/** The request-time list: exported for the component test, which calls it as the server does. */
export async function AccountOrders({ searchParams }: Readonly<{ searchParams: SearchParams }>) {
  const page = pageOf((await searchParams).page)
  const here = page === 1 ? "/account" : `/account?page=${page}`
  const result = await readForAccount(here, (session) => readAccountOrders(session, page))
  if (result.orders.length === 0) {
    return (
      <>
        <EmptyState
          heading={page === 1 ? "No orders yet" : "No older orders"}
          sentence={
            page === 1
              ? "When you buy from the stall, you'll find every order and its invoice here."
              : "Your orders are all on the pages before this one."
          }
          action={
            <Link
              href={{ pathname: page === 1 ? "/shop" : "/account" }}
              className={buttonVariants({ variant: "outline" })}
            >
              {page === 1 ? "Browse the stall" : "Back to your newest orders"}
            </Link>
          }
        />
        <OrderQuestions />
      </>
    )
  }
  return (
    <>
      <div className="flex flex-col gap-6">
        <OrderList orders={result.orders} />
        {result.hasOlder ? (
          <Link
            href={`/account?page=${page + 1}`}
            data-page-turn=""
            className={`${buttonVariants({ variant: "link" })} self-center`}
          >
            Show older orders
          </Link>
        ) : null}
      </div>
      <OrderQuestions />
    </>
  )
}

function OrdersSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">Loading your orders</span>
      <Skeleton className="h-56 w-full rounded-md md:h-36" />
      <Skeleton className="h-56 w-full rounded-md md:h-36" />
    </div>
  )
}
