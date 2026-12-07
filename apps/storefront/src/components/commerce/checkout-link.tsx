import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"

/** Checkout with its arrow. The checkout sends a shopper who isn't signed in to Sign in. */
export function CheckoutLink({ className }: { className: string }) {
  return (
    <Link href="/checkout" prefetch={false} className={className}>
      Checkout
      <ArrowRightIcon size={20} aria-hidden="true" focusable="false" />
    </Link>
  )
}
