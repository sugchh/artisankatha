import { redirect } from "next/navigation"

import Link from "next/link"

import { OrderDetail } from "@/components/order/order-detail"
import { rowButton } from "@/components/ui/button-variants"
import { recheckSessionPath } from "@/lib/auth-return-path"
import { readAccountEmail } from "@/lib/data/account"
import { SIGNED_OUT, readOrderView } from "@/lib/data/order"
import { pageContainer } from "@/lib/layout"

// An order's page (ADR 0101), read at request time behind the loader (ADR 0159). Without a session
// the backend accepts, Sign in looks at the session again and comes back here (ADR 0094). An id
// that isn't an order of the signed-in account says so under "Your order", whether another account
// placed it or no order has it. The order's confirmation went to the account's email (ADR 0139),
// which the head names, from the account read the header makes when the page loads, which React's
// cache shares in the render, so the page asks Medusa nothing more for it.

export function ConfirmationPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className={`${pageContainer} py-12`}>
      <ConfirmationContent params={params} />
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
