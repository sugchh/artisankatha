import { ArrowRightIcon } from "lucide-react"

/**
 * Checkout with its arrow: a link to the checkout, or to Sign in for a shopper who isn't signed in
 * (ADR 0092). It is the browser's own link, so the checkout is a page load of its own, which the
 * visitor count's script from the page before never reaches (ADR 0151). While something stops it, a button turned off stands in its place, focusable and
 * tied to the words that say why (ADR 0087).
 */
export function CheckoutLink({
  href,
  className,
  reasons = [],
}: {
  /** The checkout, or Sign in returning to it: `checkoutPath`. */
  href: string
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
    <a href={href} className={className}>
      {label}
    </a>
  )
}
