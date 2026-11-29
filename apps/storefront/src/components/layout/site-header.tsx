import { MenuIcon } from "lucide-react"

import { Lockup } from "@/components/layout/lockup"
import { MenuAccount } from "@/components/layout/menu-sections"
import { MobileNav } from "@/components/layout/mobile-nav"
import { MENU_NAV } from "@/components/layout/navigation"
import { SessionLinks } from "@/components/layout/session-links"

// The header of every page (DESIGN.md, Header): one row over a jute rule.
// - Below 768 px a 56 px row, 8 px and 12 px in from the screen's edges: the menu's button and the
//   lockup at the left, the account and the bag 4 px apart at the right.
// - From 768 px the page's margins, 12 px above and below, and 8 px between the icons. The menu's
//   button stays until 1,024 px, where the navigation's row will take its place.
const ROW =
  "mx-auto box-content flex min-h-14 max-w-page items-center gap-x-1 pr-3 pl-2 md:min-h-0 md:gap-x-2 md:px-8 md:py-3 lg:px-10 xl:px-16"

export function SiteHeader() {
  return (
    <header className="border-b-1 border-jute">
      <div className={ROW}>
        <div className="flex lg:hidden">
          <MobileNav items={MENU_NAV} account={<MenuAccount />} lockup={<Lockup place="menu" />}>
            <MenuIcon size={24} className="size-6" focusable="false" />
          </MobileNav>
        </div>
        <Lockup place="header" />
        <div className="ml-auto flex items-center gap-1 md:gap-2">
          <SessionLinks />
        </div>
      </div>
    </header>
  )
}
