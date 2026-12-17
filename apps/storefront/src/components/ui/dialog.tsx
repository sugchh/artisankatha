"use client"
// A dialog opens over the page, keeps the focus inside it and closes on Escape: Base UI's Dialog
// does all three, so this module runs in the browser.

import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"

import { cn } from "@/lib/utils"

// shadcn's Dialog as `npx shadcn add dialog` writes it, rewired by DESIGN.md's Dialog:
// - A cotton panel at the 24 px corner, at most 32.5rem wide and centred, 16 px from each side on a
//   phone, over a kajal scrim at 42 percent, with no shadow and no blur. The scrim does the lifting.
// - It fades in with its scrim over 200 ms, easing out, and fades out easing in. Opacity alone, so
//   reduced motion needs nothing of its own.
// - The gallery's lightbox passes its own classes for a full screen, and its backdrop's: kajal at
//   92 percent over 280 ms, a full-screen overlay's time.
// - The kit's trigger, header, footer, description and floating Close are left out. The control
//   that opens a dialog is in the page's first load and the dialog is not, so the dialog's owner
//   names that control with finalFocus. A dialog draws its own top row with its title and Close.
// - The one dialog that asks before anything else happens, the payment hold running out (ADR 0137),
//   takes Base UI's alert root over the same parts: it is an alertdialog, always modal, a press on
//   the scrim leaves it open, and its owner says what Escape does. Its first sentence describes it,
//   through the kit's description part.
function Dialog(props: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function AlertDialog(props: AlertDialogPrimitive.Root.Props) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />
}

function DialogClose(props: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-kajal/42 transition-opacity duration-200 ease-out data-ending-style:opacity-0 data-ending-style:ease-in data-starting-style:opacity-0",
        className
      )}
      {...props}
    />
  )
}

/** The dialog's panel over its scrim. `overlayClassName` changes the scrim. */
function DialogContent({
  className,
  overlayClassName,
  children,
  ...props
}: DialogPrimitive.Popup.Props & { overlayClassName?: string }) {
  return (
    <DialogPrimitive.Portal data-slot="dialog-portal">
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-dialog -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-transparent bg-cotton bg-clip-padding text-body text-kajal transition-opacity duration-200 ease-out data-ending-style:opacity-0 data-ending-style:ease-in data-starting-style:opacity-0",
          className
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-h2 text-kajal", className)}
      {...props}
    />
  )
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-body text-kajal", className)}
      {...props}
    />
  )
}

export { AlertDialog, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle }
