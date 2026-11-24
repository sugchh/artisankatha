import Link from "next/link"

import { Lockup } from "@/components/layout/lockup"
import { pageContainer } from "@/lib/layout"

// The header's link to the bag: a small label in capitals, in a box 44 px tall for a thumb.
const BAG_LINK =
  "-mr-2 inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-label font-semibold text-kajal uppercase no-underline hover:underline"

/** The header of every page: the stall's lockup, a link home, and a link to the bag, over a jute rule. */
export function SiteHeader() {
  return (
    <header className="border-b border-jute">
      <div
        className={`${pageContainer} flex min-h-14 items-center justify-between md:min-h-0 md:py-3`}
      >
        <Lockup place="header" />
        <Link href="/bag" className={BAG_LINK}>
          Bag
        </Link>
      </div>
    </header>
  )
}
