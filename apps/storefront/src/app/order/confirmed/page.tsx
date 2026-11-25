import type { Metadata } from "next"
import Link from "next/link"

import { pageContainer } from "@/lib/layout"

// The page after a purchase isn't one to find by a search.
export const metadata: Metadata = { title: "Order placed", robots: { index: false, follow: false } }

/** Where a shopper lands after Place order. It holds nobody's data, so anyone may open it. */
export default function OrderConfirmedPage() {
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">Order placed</h1>
      <p className="mt-4 max-w-measure text-lead">
        Thank you. We have your order. Pay in cash when the parcel comes.
      </p>
      <p className="mt-8">
        <Link href="/shop">Keep browsing the stall</Link>
      </p>
    </div>
  )
}
