import { ClockIcon } from "lucide-react"
import Link from "next/link"
import { useRef, type RefObject } from "react"

import { buttonVariants } from "@/components/ui/button-variants"
import { AlertDialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { holdEnded } from "@/lib/payment-hold"

// The dialog when the payment hold runs out (DESIGN.md, Dialog; ADR 0137). It is an alert dialog:
// it asks before anything else happens, its first sentence describes it, a press on the scrim leaves
// it open, and it has no Close. The focus starts on "Try paying again", which hands the press to the
// form, and Escape does what "Back to bag" does. Either closes it, and the focus goes back to Pay.
// The checkout fetches this module when the count reaches nought, so it runs in the browser without
// a directive of its own.

// Every action inside a dialog is large. From 768 px "Try paying again" takes the row's width.
const TRY_AGAIN = `${buttonVariants({ size: "lg" })} md:flex-1`
const BACK_TO_BAG = buttonVariants({ variant: "outline", size: "lg" })

export function HoldEndedDialog({
  open,
  email,
  onRetry,
  onLeave,
  returnFocus,
}: Readonly<{
  open: boolean
  /** The account's email, where the word about a payment made as time ran out goes. */
  email: string
  /** "Try paying again": the form presses Pay again. */
  onRetry: () => void
  /** "Back to bag", or Escape: the dialog closes as the bag opens. */
  onLeave: () => void
  /** Pay, where the focus goes once the dialog has closed. */
  returnFocus: RefObject<HTMLElement | null>
}>) {
  const retry = useRef<HTMLButtonElement>(null)
  const back = useRef<HTMLAnchorElement>(null)
  const words = holdEnded(email)
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        // Only Escape asks to close an alert dialog: it goes back to the bag.
        if (!next) back.current?.click()
      }}
    >
      <DialogContent
        initialFocus={retry}
        finalFocus={returnFocus}
        className="max-h-[calc(100dvh-2rem)] gap-6 overflow-y-auto overscroll-contain p-8"
      >
        <span className="flex size-14 shrink-0 items-center justify-center rounded-pill bg-haldi-soft text-kajal">
          <ClockIcon size={24} className="size-6" aria-hidden="true" focusable="false" />
        </span>
        <div className="flex flex-col gap-3">
          <DialogTitle>{words.title}</DialogTitle>
          <DialogDescription>{words.lead}</DialogDescription>
          {/* A long email breaks rather than widen the panel. */}
          <p className="text-body wrap-anywhere text-dust">{words.rest}</p>
        </div>
        <div className="flex flex-col gap-3 md:flex-row">
          <button ref={retry} type="button" className={TRY_AGAIN} onClick={onRetry}>
            Try paying again
          </button>
          <Link ref={back} href="/bag" prefetch={false} className={BACK_TO_BAG} onClick={onLeave}>
            Back to bag
          </Link>
        </div>
        <p className="text-small text-dust">{words.note}</p>
      </DialogContent>
    </AlertDialog>
  )
}
