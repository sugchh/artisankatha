import type { Metadata } from "next"
import Link from "next/link"

import { pageContainer } from "@/lib/layout"

export const metadata: Metadata = { title: "Page not found" }

/** What a shopper sees at an address the store doesn't have: what happened, and a way on. */
export default function NotFound() {
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">This page has wandered off</h1>
      <p className="mt-4 max-w-measure text-lead">
        The link may be old, or the page may have moved. Start again from the shop.
      </p>
      <p className="mt-8">
        <Link href="/shop">See all pieces</Link>
      </p>
    </div>
  )
}
