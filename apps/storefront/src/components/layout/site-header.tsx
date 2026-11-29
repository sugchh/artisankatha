import { Lockup } from "@/components/layout/lockup"
import { SessionLinks } from "@/components/layout/session-links"
import { pageContainer } from "@/lib/layout"

/** The header of every page: the lockup, which links home, then the account and the bag as icons, 4 px apart on a phone and 8 px from 768 px. */
export function SiteHeader() {
  return (
    <header className="border-b-1 border-jute">
      <div
        className={`${pageContainer} flex min-h-14 items-center justify-between md:min-h-0 md:py-3`}
      >
        <Lockup place="header" />
        <div className="flex items-center gap-1 md:gap-2">
          <SessionLinks />
        </div>
      </div>
    </header>
  )
}
