"use client"
// The mark on the item of the page shown comes from the address, which the router knows in the
// browser. On the server, the header is drawn once for every page.

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { Suspense } from "react"

import type { NavItem } from "@/components/layout/navigation"
import { currentNavItem } from "@/lib/current-nav"

// The navigation's items (DESIGN.md, Header). From 768 px to 1,023 px they are a strip whose words
// stand 24 px apart, and the strip scrolls sideways when enlarged text leaves it no room. From
// 1,024 px they are a centred row, 32 px apart from 1,440 px, which wraps onto a second centred
// line before it leaves the page's margins. Each cell is at least 44 px each way, so "Art" is as
// easy to press as "Home and living". Each item is in the Label role at 600, kajal.
//
// The item of the page shown carries aria-current="page", and the mark hangs on that attribute
// alone: 700, with a 3 px kajal underline 8 px under the words. So an item can't look current
// without saying so to a screen reader. Each cell keeps the width of its words at both weights:
// an invisible copy lies under them at the weight they aren't drawn in, 700 under an item at rest
// and 600 under the current one, with an empty alternative text so no name is read twice. Marking
// an item then moves none of the others, whichever weight a browser draws wider: Chrome on Linux
// draws "NEW IN" a pixel wider at 600 than at 700.
//
// Every page loads this island, so its classes are joined as written, with no merge.
const LIST = "flex w-max gap-2 px-6 lg:w-auto lg:flex-wrap lg:justify-center lg:px-0 xl:gap-4"
const CELL =
  'inline-flex min-h-11 min-w-11 flex-col items-center justify-center px-2 text-label font-semibold text-kajal uppercase no-underline after:invisible after:h-0 after:overflow-hidden after:font-bold after:content-[attr(data-label)_/_""] hover:underline aria-[current=page]:font-bold aria-[current=page]:underline aria-[current=page]:decoration-kajal aria-[current=page]:decoration-3 aria-[current=page]:underline-offset-8 aria-[current=page]:after:font-semibold'

/** The item that the page shown is, for the header's row and the menu's rows. */
export function useCurrentNavItem(items: readonly NavItem[]): NavItem | null {
  return currentNavItem(items, usePathname(), useSearchParams())
}

function Links({ items, current }: { items: readonly NavItem[]; current: NavItem | null }) {
  return (
    <ul className={LIST}>
      {items.map((item) => (
        <li key={item.label} className="shrink-0">
          <Link
            href={item.href}
            aria-current={item === current ? "page" : undefined}
            data-label={item.label}
            className={CELL}
          >
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  )
}

function CurrentAwareLinks({ items }: { items: readonly NavItem[] }) {
  return <Links items={items} current={useCurrentNavItem(items)} />
}

/**
 * The navigation's links. A page drawn ahead of time has no address yet, so the part that reads
 * it waits behind a boundary of its own, and the same links, unmarked, stand in for it. The shell
 * keeps every link, and the mark arrives with the address.
 */
export function NavLinks({ items }: { items: readonly NavItem[] }) {
  return (
    <Suspense fallback={<Links items={items} current={null} />}>
      <CurrentAwareLinks items={items} />
    </Suspense>
  )
}
