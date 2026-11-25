"use client"

import { pageContainer } from "@/lib/layout"

/** What a shopper sees when the checkout gets no answer, or an answer it can't use. */
export default function CheckoutError() {
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="flex max-w-measure flex-col gap-6">
        <h1 className="text-h1">The checkout stopped</h1>
        <p>
          We got no answer, so we can&apos;t say whether your order is placed. If you paid online,
          leave your bag as it is. Open the checkout again and press Pay: if the money is there,
          that places your order, and you pay nothing more.
        </p>
        <p>
          {/* A link of the browser's own, so that the whole page comes again. */}
          <a href="/checkout">Open the checkout again</a>
        </p>
      </div>
    </div>
  )
}
