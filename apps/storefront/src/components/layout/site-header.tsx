import { CircleHelpIcon, MenuIcon } from "lucide-react"
import Link from "next/link"

import { CheckoutBack, CheckoutLinks } from "@/components/layout/checkout-links"
import { Lockup } from "@/components/layout/lockup"
import { MenuAccount, MenuHelp } from "@/components/layout/menu-sections"
import { MobileNav } from "@/components/layout/mobile-nav"
import { NavLinks } from "@/components/layout/nav-links"
import { HELP, MENU_NAV, PRIMARY_NAV } from "@/components/layout/navigation"
import { HeaderSearch, SearchLink } from "@/components/layout/search-form"
import { SessionLinks } from "@/components/layout/session-links"
import { PinnedRow } from "@/components/layout/shell-islands"
import { readMenuCrafts } from "@/lib/data/pieces"
import { OFF_CHECKOUT, UNDER_SEARCH_START, headerIcon, pageContainer } from "@/lib/layout"

// The header of every page (DESIGN.md, Header): one row over a jute rule, then from 768 px the
// navigation over a rule of its own.
// - Below 768 px a 56 px row, 8 px and 12 px in from the screen's edges: the menu's button and the
//   lockup at the left, the search, the account and the bag 4 px apart at the right. The navigation
//   and Help are in the menu.
// - From 768 px the page's margins, 12 px above and below, and 8 px between the icons. Under the
//   row's rule the navigation is a strip, 12 px from each rule, and the menu's button stays.
// - From 1,024 px the search is a field across the middle, 40 px from the lockup and the icons, the
//   navigation is a centred row, 8 px from each rule, and the menu's button is gone. The field asks
//   for 240 px, room for "Search pieces", so with the text enlarged the row wraps: the icons
//   take a line of their own, and then the field one too. On the checkout the row holds the lockup,
//   "Secure checkout", Help in words and the way back to the bag, and the navigation is gone, so
//   nothing leads away from paying by accident.
// The row is pinned, leaves on the way down and comes back alone on the way up (shell-islands.tsx),
// while the announcement bar and the navigation scroll with the page. A box that sticks stops at
// its parent's end, so the header takes no box of its own, and the row sticks for the whole page.
const ROW =
  "mx-auto box-content flex min-h-14 max-w-page flex-wrap items-center gap-x-1 pr-3 pl-2 md:min-h-0 md:gap-x-2 md:gap-y-3 md:px-8 md:py-3 lg:gap-x-10 lg:px-10 xl:px-16"
// Until 1,024 px the strip reaches over the page's 32 px margins to the screen's edges and scrolls
// sideways there. Its list takes the margin back as padding (nav-links.tsx), so the first item
// starts on the column line, and an item that focus scrolls into view keeps a margin's room.
const STRIP =
  "-mx-8 overflow-x-auto overscroll-x-contain scroll-px-8 py-3 lg:mx-0 lg:overflow-visible lg:py-2"

export function SiteHeader() {
  return (
    <header className={`contents ${UNDER_SEARCH_START}`}>
      <PinnedRow>
        <div className={ROW}>
          <div className={`flex lg:hidden ${OFF_CHECKOUT}`}>
            <MobileNav
              items={MENU_NAV}
              crafts={readMenuCrafts()}
              account={<MenuAccount />}
              help={<MenuHelp />}
              lockup={<Lockup place="menu" />}
            >
              <MenuIcon size={24} className="size-6" focusable="false" />
            </MobileNav>
          </div>
          <CheckoutBack />
          <Lockup place="header" />
          <div className={`hidden lg:block lg:grow lg:basis-60 ${OFF_CHECKOUT}`}>
            <HeaderSearch />
          </div>
          <div className={`ml-auto flex items-center gap-1 md:gap-2 ${OFF_CHECKOUT}`}>
            <SearchLink />
            <Link
              href={HELP.href}
              aria-label={HELP.label}
              className={`${headerIcon} max-md:hidden`}
            >
              <CircleHelpIcon size={24} className="size-6" focusable="false" />
            </Link>
            <SessionLinks />
          </div>
          <CheckoutLinks />
        </div>
      </PinnedRow>
      <nav
        aria-label="Primary"
        className={`hidden border-b-1 border-jute md:block ${OFF_CHECKOUT}`}
      >
        <div className={pageContainer}>
          <div className={STRIP}>
            <NavLinks items={PRIMARY_NAV} />
          </div>
        </div>
      </nav>
    </header>
  )
}
