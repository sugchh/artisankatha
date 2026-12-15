import { XIcon } from "lucide-react"
import { useRef, type ReactNode, type RefObject } from "react"

import { buttonVariants } from "@/components/ui/button-variants"
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { closeOnLink } from "@/lib/close-on-link"
import { useMediaQuery, WIDE } from "@/lib/media-query"

// Shop by type, behind the rail's All types (DESIGN.md, Shop by type): every type with pieces for
// sale, A to Z, in a bottom sheet below 768 px and in a dialog from 768 px. Both are named by their
// title, in H2, with a Close at its right: plain in the sheet, as a phone's bottom sheets have it,
// and ringed in the dialog. The list scrolls under the title on a short screen. Close takes the
// focus as it opens, and All types takes it back as it closes: by Close, by Escape, or by a press
// on the scrim. A press on a type closes it too, since the router moves the page under it, and a
// sheet left open would cover the new one. all-types-control.tsx fetches this module on demand, so
// it runs in the browser without a directive of its own.

const TITLE = "Shop by type"

export function TypeSheet({
  open,
  onOpenChange,
  opener,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The All types tile, which takes the focus back when this closes. */
  opener: RefObject<HTMLElement | null>
  /** The list of types. */
  children: ReactNode
}) {
  const close = useRef<HTMLButtonElement>(null)
  const wide = useMediaQuery(WIDE)
  const state = { open, onOpenChange }
  const content = {
    initialFocus: close,
    finalFocus: opener,
    onClick: closeOnLink(onOpenChange),
  }
  const cross = <XIcon size={20} focusable="false" />

  return wide ? (
    <Dialog {...state}>
      <DialogContent {...content} className="max-h-[calc(100dvh-2rem)] max-w-208 pt-8">
        <div className="flex shrink-0 items-center justify-between gap-4 px-8">
          <DialogTitle>{TITLE}</DialogTitle>
          <DialogClose
            ref={close}
            aria-label="Close"
            className={buttonVariants({ variant: "ringed", size: "icon" })}
          >
            {cross}
          </DialogClose>
        </div>
        <div className="overflow-y-auto overscroll-contain px-8 pt-6 pb-8">{children}</div>
      </DialogContent>
    </Dialog>
  ) : (
    <Sheet {...state}>
      <SheetContent {...content} side="bottom">
        <div className="flex min-h-13 shrink-0 items-center justify-between gap-3 pr-3 pl-5">
          <SheetTitle className="text-h2">{TITLE}</SheetTitle>
          <SheetClose
            ref={close}
            aria-label="Close"
            className={buttonVariants({ variant: "plain", size: "icon" })}
          >
            {cross}
          </SheetClose>
        </div>
        <div className="overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </SheetContent>
    </Sheet>
  )
}
