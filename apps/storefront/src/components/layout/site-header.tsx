import Link from "next/link"

import { Lockup } from "@/components/layout/lockup"
import { pageContainer } from "@/lib/layout"

// A link at the header's end: a small label in capitals, in a box 44 px tall for a thumb.
const END_LINK =
  "inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-label font-semibold text-kajal uppercase no-underline hover:underline"

/** The header of every page: the lockup, which links home, then the account and the bag. */
export function SiteHeader() {
  return (
    <header className="border-b-1 border-jute">
      <div
        className={`${pageContainer} flex min-h-14 items-center justify-between md:min-h-0 md:py-3`}
      >
        <Lockup place="header" />
        <div className="-mr-2 flex items-center gap-1">
          <Link href="/account" className={END_LINK}>
            Account
          </Link>
          <Link href="/bag" className={END_LINK}>
            Bag
          </Link>
        </div>
      </div>
    </header>
  )
}
