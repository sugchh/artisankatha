import { ArrowLeftIcon, LockIcon } from "lucide-react"
import Link from "next/link"

import { HELP } from "@/components/layout/navigation"
import { buttonVariants } from "@/components/ui/button-variants"
import { ON_CHECKOUT, ON_PHONE_CHECKOUT } from "@/lib/layout"

// The checkout's header (DESIGN.md, Checkout's header). Every page's header holds these, hidden,
// and they show while the checkout is the page shown (lib/layout.ts), so the shell is one for every
// page. Help keeps its place before the row's right edge, a neem link in words here, as the way
// back to the bag is.

/** A phone's way back to the bag: an arrow before the lockup, where the menu's button stands. */
export function CheckoutBack() {
  return (
    <Link
      href="/bag"
      aria-label="Back to bag"
      className={`hidden size-11 shrink-0 items-center justify-center rounded-pill border border-transparent text-kajal no-underline hover:bg-khadi active:bg-khadi ${ON_PHONE_CHECKOUT}`}
    >
      <ArrowLeftIcon size={20} aria-hidden="true" focusable="false" />
    </Link>
  )
}

/**
 * "Secure checkout", its lock alone on a phone, then Help, and from 768 px the way back to the bag.
 */
export function CheckoutLinks() {
  return (
    <div
      className={`ml-auto hidden flex-wrap items-center justify-end gap-1 md:gap-4 ${ON_CHECKOUT}`}
    >
      <p className="flex min-h-11 items-center gap-2 px-2 text-small font-medium text-kajal">
        <LockIcon
          size={20}
          className="size-5 shrink-0 text-neem"
          aria-hidden="true"
          focusable="false"
        />
        <span className="max-md:sr-only">Secure checkout</span>
      </p>
      <Link href={HELP.href} className={buttonVariants({ variant: "link" })}>
        {HELP.label}
      </Link>
      <Link href="/bag" className={`${buttonVariants({ variant: "link" })} max-md:hidden`}>
        <ArrowLeftIcon size={20} aria-hidden="true" focusable="false" />
        Back to bag
      </Link>
    </div>
  )
}
