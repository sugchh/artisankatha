import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"

/**
 * Checkout with its arrow, a link to the checkout, which sends a shopper who isn't signed in to Sign
 * in. While something stops it, a button turned off stands in its place, focusable and tied to the
 * words that say why (ADR 0087).
 */
export function CheckoutLink({
  className,
  reasons = [],
}: {
  className: string
  /** The ids of the words that say why Checkout waits: none while nothing stops it. */
  reasons?: readonly string[]
}) {
  const label = (
    <>
      Checkout
      <ArrowRightIcon size={20} aria-hidden="true" focusable="false" />
    </>
  )
  return reasons.length > 0 ? (
    <button
      type="button"
      aria-disabled="true"
      aria-describedby={reasons.join(" ")}
      className={className}
    >
      {label}
    </button>
  ) : (
    <Link href="/checkout" prefetch={false} className={className}>
      {label}
    </Link>
  )
}
