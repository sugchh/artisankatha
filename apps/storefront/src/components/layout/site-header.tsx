import { Lockup } from "@/components/layout/lockup"
import { pageContainer } from "@/lib/layout"

/** The header of every page: the stall's lockup, a link home, over a jute rule. */
export function SiteHeader() {
  return (
    <header className="border-b border-jute">
      <div className={`${pageContainer} flex min-h-14 items-center md:min-h-0 md:py-3`}>
        <Lockup place="header" />
      </div>
    </header>
  )
}
