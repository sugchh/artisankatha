"use client"
// The menu's button opens the drawer and takes the focus back when it closes, in the browser.

import { useRef, useState, type ReactNode } from "react"

import type { NavItem } from "@/components/layout/navigation"
import type { MenuCraft } from "@/lib/data/pieces"
import { headerIcon } from "@/lib/layout"
import { useOnDemand } from "@/lib/on-demand"

// The phone menu's button, below 1,024 px. Every page carries the header, so the button is all that
// the first load holds: the drawer, with Base UI's Dialog under it, is a module of its own, fetched
// when a shopper first reaches for the button by pointer or by focus. The rows, the account's row,
// the help links, the lockup and the icon come from the server as props, so this island imports no
// icon, no mark and no cookie reader. The crafts come as a promise, which only a request settles:
// the button is in the page's static shell, and the drawer waits for them when it opens.
const loadDrawer = () => import("@/components/layout/menu-drawer")

export function MobileNav({
  items,
  crafts,
  account,
  help,
  lockup,
  children,
}: {
  /** The menu's rows. */
  items: readonly NavItem[]
  /** The crafts under them, read at request time. The promise never fails. */
  crafts: Promise<readonly MenuCraft[]>
  /** The account's row at the top of the drawer, drawn by the server at request time. */
  account: ReactNode
  /** The help links at the drawer's foot, drawn by the server. */
  help: ReactNode
  /** The lockup at the start of the drawer's top row, drawn by the server. */
  lockup: ReactNode
  /** The button's icon, drawn by the server. */
  children: ReactNode
}) {
  const button = useRef<HTMLButtonElement>(null)
  const drawer = useOnDemand(loadDrawer)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label="Open menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={drawer.warm}
        onFocus={drawer.warm}
        onClick={async () => setOpen(await drawer.fetch())}
        className={headerIcon}
      >
        {children}
      </button>
      {drawer.module ? (
        <drawer.module.MenuDrawer
          items={items}
          crafts={crafts}
          account={account}
          help={help}
          lockup={lockup}
          open={open}
          onOpenChange={setOpen}
          opener={button}
        />
      ) : null}
    </>
  )
}
