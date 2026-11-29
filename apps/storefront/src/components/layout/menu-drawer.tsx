import { ChevronRightIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useRef, type MouseEvent, type ReactNode, type RefObject } from "react"

import type { NavItem } from "@/components/layout/navigation"
import { buttonVariants } from "@/components/ui/button-variants"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"

// The phone menu (DESIGN.md, Header and Sheets and drawers): a sheet from the left. A 56 px top row
// holds the lockup and the ringed Close, then the rows, 52 px each with a dust chevron. The Close
// takes the focus when it opens. It keeps the focus inside, closes on Escape, on the scrim and on any
// link it holds, and gives the focus back to the menu's button. Its rows are plain links that close the drawer as they navigate, so the drawer
// never outlives the page it opened on. mobile-nav.tsx fetches this module on demand, so it runs in
// the browser without a directive of its own.
const ROW =
  "focus-inset flex min-h-13 items-center justify-between gap-3 px-5 text-lead font-semibold text-kajal no-underline hover:bg-khadi"

export function MenuDrawer({
  items,
  lockup,
  open,
  onOpenChange,
  opener,
}: {
  items: readonly NavItem[]
  lockup: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The menu's button, which takes the focus back when the drawer closes. */
  opener: RefObject<HTMLElement | null>
}) {
  const close = useRef<HTMLButtonElement>(null)
  const closeOnLink = (event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest("a")) onOpenChange(false)
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent initialFocus={close} finalFocus={opener} onClick={closeOnLink}>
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
        <nav aria-label="Menu" className="flex-1 overflow-y-auto overscroll-contain pb-4">
          <ul>
            {items.map((item) => (
              <li key={item.label}>
                <Link href={item.href} className={ROW}>
                  {item.label}
                  <ChevronRightIcon
                    size={20}
                    className="size-5 shrink-0 text-dust"
                    focusable="false"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </SheetContent>
    </Sheet>
  )
}
