import type { PaymentProvider } from "@artisankatha/shared"
import { useReducer, type RefObject } from "react"

import type { PaymentState } from "@/lib/actions/checkout"
import { useOnDemand } from "@/lib/on-demand"

/** Pay's answer once it is accepted: the hold it started, and what Razorpay's window needs. */
export type Started = Extract<PaymentState, { ok: true }>

/**
 * Where one answer's hold has got to: running; its window handed back a payment; its count reached
 * nought; the dialog that says so is open; or an action closed that dialog.
 */
type Phase = "running" | "paid" | "lapsed" | "ended" | "closed"

/** The phases each one can follow. A count that reaches nought after a payment changes nothing. */
const FROM: Readonly<Record<Exclude<Phase, "running">, readonly Phase[]>> = {
  paid: ["running"],
  lapsed: ["running"],
  ended: ["lapsed"],
  closed: ["lapsed", "ended"],
}

type Hold = Readonly<{ answer: Started | null; phase: Phase }>
type Move = Readonly<{ to: Exclude<Phase, "running">; answer: Started }>

/** A hold belongs to its answer: a new answer of Pay starts a hold of its own. */
function moved(hold: Hold, { to, answer }: Move): Hold {
  const phase = hold.answer === answer ? hold.phase : "running"
  return FROM[to].includes(phase) ? { answer, phase: to } : hold
}

/** The dialog that says the hold ran out, fetched when it does. */
const loadHoldEnded = () => import("@/components/commerce/hold-ended-dialog")

/**
 * The payment hold's life at the checkout (ADR 0137). The bar and the sentence show while the hold
 * runs, and while the store confirms a payment the window handed back, so nothing moves under the
 * shopper as Pay says "Confirming payment". When the count reaches nought while paying online is
 * the choice, the dialog that says so is fetched and opens over the page; with cash on delivery
 * chosen it opens only if the shopper chooses to pay online again. "Try paying again" presses Pay
 * again, which starts a new attempt, and "Back to bag" goes to the bag.
 */
export function usePaymentHold({
  started,
  way,
  confirming,
  email,
  form,
  pay,
}: Readonly<{
  started: Started | null
  way: PaymentProvider
  /** The store is confirming a payment the window handed back. */
  confirming: boolean
  /** The account's email, which the dialog names. */
  email: string
  form: RefObject<HTMLFormElement | null>
  /** Pay, where the focus goes back once the dialog closes. */
  pay: RefObject<HTMLButtonElement | null>
}>) {
  const [hold, move] = useReducer(moved, { answer: null, phase: "running" })
  const phase = started !== null && hold.answer === started ? hold.phase : "running"
  const endedDialog = useOnDemand(loadHoldEnded)

  /** Fetches the dialog, and opens it once it is drawn closed. A page that can't fetch it reloads. */
  async function showEnded(answer: Started) {
    if (await endedDialog.fetch()) move({ to: "ended", answer })
  }

  return {
    holding: started !== null && (phase === "running" || (phase === "paid" && confirming)),
    lapsed: phase === "lapsed" || phase === "ended" || phase === "closed",
    /** The window handed back a payment: the hold is over for the shopper once it is confirmed. */
    paid: (answer: Started) => move({ to: "paid", answer }),
    /** The count reached nought. */
    onLapse() {
      if (!started || phase !== "running") return
      move({ to: "lapsed", answer: started })
      if (way === "razorpay") void showEnded(started)
      else endedDialog.warm()
    },
    /** Paying online is chosen again: a hold that ran out meanwhile says so now. */
    onChooseOnline() {
      if (started && phase === "lapsed") void showEnded(started)
    },
    dialog:
      started && endedDialog.module ? (
        <endedDialog.module.HoldEndedDialog
          open={phase === "ended" && way === "razorpay"}
          email={email}
          onRetry={() => {
            move({ to: "closed", answer: started })
            form.current?.requestSubmit()
          }}
          onLeave={() => move({ to: "closed", answer: started })}
          returnFocus={pay}
        />
      ) : null,
  }
}
