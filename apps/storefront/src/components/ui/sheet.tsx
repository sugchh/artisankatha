"use client"
// A drawer that opens over the page, keeps the focus inside it and closes on Escape: Base UI's
// Dialog does all three, so this module runs in the browser.

import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"

import { cn } from "@/lib/utils"

// shadcn's Sheet as `npx shadcn add sheet` writes it, rewired by DESIGN.md's "Sheets and drawers":
// - Cotton over a kajal scrim at 42 percent, with no shadow and no blur. The scrim does the lifting.
// - The menu's side, the left: five sixths of a phone's screen with its open corners at 24 px, then
//   at most 25rem from 768 px with 16 px corners. The bag drawer and the bottom sheets add their
//   sides when they come.
// - It slides in from the edge over 280 ms on a phone and 240 ms from 768 px, easing out, and leaves
//   over 200 ms, easing in. The scrim fades over 200 ms. With reduced motion it fades in place.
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

/** The drawer from the left edge, over its scrim. */
function SheetContent({ className, children, ...props }: SheetPrimitive.Popup.Props) {
  return (
    <SheetPrimitive.Portal data-slot="sheet-portal">
      <SheetOverlay />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex h-full w-5/6 flex-col rounded-r-lg border border-transparent bg-cotton text-body text-kajal transition-[translate,opacity] duration-200 ease-in data-open:duration-280 data-open:ease-out data-starting-style:-translate-x-full data-ending-style:-translate-x-full md:w-full md:max-w-menu md:rounded-r-md md:data-open:duration-240 motion-reduce:data-starting-style:translate-x-0 motion-reduce:data-starting-style:opacity-0 motion-reduce:data-ending-style:translate-x-0 motion-reduce:data-ending-style:opacity-0",
          className
        )}
        {...props}
      >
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
