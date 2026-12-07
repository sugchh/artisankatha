"use client"
// A drawer that opens over the page, keeps the focus inside it and closes on Escape: Base UI's
// Dialog does all three, so this module runs in the browser.

import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"

import { cn } from "@/lib/utils"

// shadcn's Sheet as `npx shadcn add sheet` writes it, rewired by DESIGN.md's "Sheets and drawers":
// - Cotton over a kajal scrim at 42 percent, with no shadow and no blur. The scrim does the lifting.
// - Three sides, each rounding only its open side. The right, for the bag drawer from 768 px: the
//   screen's height and at most 27.5rem wide, its open corners at 16 px. The left, for the menu:
//   five sixths of a phone's screen with its open corners at 24 px, then at most 25rem from 768 px
//   with 16 px corners. The bottom, for Sort's and the filters' sheets and the bag below 768 px:
//   the screen's width and at most 85 % of its height, its two top corners at 24 px, with a 40 by
//   5 px jute grabber 8 px from the top. The grabber is a cue, not a control, so a screen reader
//   skips it. Tests find it by its data-slot, as in the old store.
// - It slides in from its edge, easing out: the menu over 280 ms on a phone and 240 ms from 768 px,
//   the bag drawer and the bottom sheet over 240 ms. It leaves over 200 ms, easing in. The scrim
//   fades over 200 ms.
//   With reduced motion it fades in place.
// - The kit's trigger, header, footer, description and floating Close are left out. The menu's
//   button is a plain button in every page's first load, and the menu draws its own top row.
function Sheet(props: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetClose(props: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-kajal/42 transition-opacity duration-200 ease-out data-ending-style:opacity-0 data-ending-style:ease-in data-starting-style:opacity-0",
        className
      )}
      {...props}
    />
  )
}

// Each side's place, size, corners and slide. The classes they share are in SheetContent.
const SIDES = {
  right:
    "inset-y-0 right-0 h-full w-full max-w-drawer rounded-l-md data-open:duration-240 data-starting-style:translate-x-full data-ending-style:translate-x-full motion-reduce:data-starting-style:translate-x-0 motion-reduce:data-ending-style:translate-x-0",
  left: "inset-y-0 left-0 h-full w-5/6 rounded-r-lg data-open:duration-280 data-starting-style:-translate-x-full data-ending-style:-translate-x-full md:w-full md:max-w-menu md:rounded-r-md md:data-open:duration-240 motion-reduce:data-starting-style:translate-x-0 motion-reduce:data-ending-style:translate-x-0",
  bottom:
    "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-lg data-open:duration-240 data-starting-style:translate-y-full data-ending-style:translate-y-full motion-reduce:data-starting-style:translate-y-0 motion-reduce:data-ending-style:translate-y-0",
} as const

/** The drawer from the right or the left edge, or the sheet from the bottom, over its scrim. */
function SheetContent({
  side = "left",
  className,
  children,
  ...props
}: SheetPrimitive.Popup.Props & { side?: keyof typeof SIDES }) {
  return (
    <SheetPrimitive.Portal data-slot="sheet-portal">
      <SheetOverlay />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          "fixed z-50 flex flex-col border border-transparent bg-cotton text-body text-kajal transition-[translate,opacity] duration-200 ease-in data-open:ease-out motion-reduce:data-starting-style:opacity-0 motion-reduce:data-ending-style:opacity-0",
          SIDES[side],
          className
        )}
        {...props}
      >
        {side === "bottom" ? (
          <div
            data-slot="sheet-grabber"
            aria-hidden="true"
            className="mx-auto mt-2 h-1.25 w-10 shrink-0 rounded-pill bg-jute"
          />
        ) : null}
        {children}
      </SheetPrimitive.Popup>
    </SheetPrimitive.Portal>
  )
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn("text-h3 text-kajal", className)}
      {...props}
    />
  )
}

export { Sheet, SheetClose, SheetContent, SheetTitle }
