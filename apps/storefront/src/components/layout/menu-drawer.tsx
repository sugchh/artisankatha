import { ChevronRightIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { Suspense, use, useRef, type ReactNode, type RefObject } from "react"

import { useCurrentNavItem } from "@/components/layout/nav-links"
import { CRAFTS_OF_INDIA, craftCrumb, type NavItem } from "@/components/layout/navigation"
import { Photograph } from "@/components/piece/photograph"
import { buttonVariants } from "@/components/ui/button-variants"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { closeOnLink } from "@/lib/close-on-link"
import type { MenuCraft } from "@/lib/data/pieces"

// The phone menu (DESIGN.md, Header and Sheets and drawers): a sheet from the left. A 56 px top row
// holds the lockup and the ringed Close, which takes the focus when the menu opens. Then the
// account's row, drawn by the server, and the navigation's rows, 52 px each with a dust chevron:
// the row of the page shown at 700 with aria-current, the others at 600. Under them the crafts
// (DESIGN.md, Craft tiles), and last the help links, drawn by the server. The menu keeps the focus
// inside, closes on Escape, on the scrim and on any link it holds, and gives the focus back to the
// menu's button. Its rows are plain links that close the drawer as they navigate, so the drawer
// never outlives the page it opened on. mobile-nav.tsx fetches this module on demand, so it runs in
// the browser without a directive of its own, and no photograph of a craft is in a page before its
// menu opens.
const ROW =
  "focus-inset flex min-h-13 items-center justify-between gap-3 px-5 text-lead text-kajal no-underline hover:bg-khadi"
const CHEVRON = (
  <ChevronRightIcon size={20} className="size-5 shrink-0 text-dust" focusable="false" />
)

/**
 * The crafts with pieces for sale, 4 px under a jute rule: Crafts of India, to the crafts' page,
 * then each craft's photograph beside its name in Body 500 over its district, in a 56 px row to its
 * own page. The row of the page shown says so and goes to 700. Nothing while no craft has a piece.
 */
function MenuCrafts({ crafts }: { crafts: Promise<readonly MenuCraft[]> }) {
  const rows = use(crafts).map((craft) => ({
    ...craft,
    item: { label: craft.name, href: { pathname: craftCrumb(craft).path } },
  }))
  const current = useCurrentNavItem([CRAFTS_OF_INDIA, ...rows.map(({ item }) => item)])
  if (rows.length === 0) return null
  return (
    <section aria-labelledby="menu-crafts" className="mt-1 border-t-1 border-jute pt-1">
      <h3 id="menu-crafts">
        <Link
          href={CRAFTS_OF_INDIA.href}
          aria-current={current === CRAFTS_OF_INDIA ? "page" : undefined}
          className={`${ROW} font-bold`}
        >
          {CRAFTS_OF_INDIA.label}
          {CHEVRON}
        </Link>
      </h3>
      <ul>
        {rows.map(({ item, district, photo }) => (
          <li key={item.label}>
            <Link
              href={item.href}
              aria-current={item === current ? "page" : undefined}
              className="focus-inset flex min-h-14 items-center gap-3 px-5 py-1 text-kajal no-underline hover:bg-khadi"
            >
              <Photograph src={photo} width={40} fetch="lazy" look="row" />
              <span className="flex min-w-0 flex-col wrap-anywhere">
                <span className={item === current ? "font-bold" : "font-medium"}>{item.label}</span>
                {district ? <span className="text-small text-dust">{district}</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function MenuDrawer({
  items,
  crafts,
  account,
  help,
  lockup,
  open,
  onOpenChange,
  opener,
}: {
  items: readonly NavItem[]
  /** The crafts under the navigation, a promise the server settles at request time. */
  crafts: Promise<readonly MenuCraft[]>
  /** The account's row over the navigation, drawn by the server. */
  account: ReactNode
  /** The help links under the crafts, drawn by the server. */
  help: ReactNode
  lockup: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The menu's button, which takes the focus back when the drawer closes. */
  opener: RefObject<HTMLElement | null>
}) {
  const close = useRef<HTMLButtonElement>(null)
  // The page's address is the browser's: the router gives it to the menu as it changes.
  const current = useCurrentNavItem(items)
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent initialFocus={close} finalFocus={opener} onClick={closeOnLink(onOpenChange)}>
        <div className="flex min-h-14 shrink-0 items-center justify-between pr-3 pl-5">
          {lockup}
          <SheetClose
            ref={close}
            aria-label="Close menu"
            className={buttonVariants({ variant: "ringed", size: "icon" })}
          >
            <XIcon size={20} focusable="false" />
          </SheetClose>
        </div>
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <div className="flex-1 overflow-y-auto overscroll-contain pb-4">
          {account}
          <nav aria-label="Menu">
            <ul>
              {items.map((item) => (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    aria-current={item === current ? "page" : undefined}
                    className={`${ROW} ${item === current ? "font-bold" : "font-semibold"}`}
                  >
                    {item.label}
                    {CHEVRON}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <Suspense fallback={null}>
            <MenuCrafts crafts={crafts} />
          </Suspense>
          {help}
        </div>
      </SheetContent>
    </Sheet>
  )
}
