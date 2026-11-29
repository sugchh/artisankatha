"use client"

import { RAZORPAY } from "@artisankatha/shared"
import { useEffect, useRef, useState, useTransition, type ReactNode, type SubmitEvent } from "react"

import { loadRazorpay, openRazorpay } from "@/components/commerce/razorpay-window"
import { SubmitButton } from "@/components/commerce/submit-button"
import { rowButton } from "@/components/ui/button-variants"
import { finishPayment, placeOrder, startPayment } from "@/lib/actions/checkout"
import type { Claim } from "@/lib/razorpay"

// What the page says under the button, by where an online payment stands.
const WORDS = {
  ready: null,
  opening: "Opening the payment window.",
  paying: "Pay in the window over this page. If it's gone, press Pay to open it again.",
  closed: "You closed the payment window, so nothing is ordered. Press Pay to open it again.",
  blocked:
    "The payment window didn't open, so nothing is ordered. Try again, or choose cash on delivery.",
  confirming: "Confirming your payment. Keep this page open.",
  unconfirmed:
    "Razorpay doesn't show your payment yet. Press Pay again: if the money is there, that places your order, and you pay nothing more.",
  changed:
    "Your bag changed while you paid. Keep Razorpay's message, and ask us about this payment before you pay again.",
} as const
type Step = keyof typeof WORDS

// The button takes no press while the server works. It takes one while the window is open, since
// a window that fails can close and call nothing. A second press opens the same payment.
const BUSY: readonly Step[] = ["opening", "confirming"]
// Each of these brings the shopper back from the window, so the focus goes to the button.
const BACK: readonly Step[] = ["closed", "blocked", "unconfirmed", "changed"]

type Props = Readonly<{ children: ReactNode; label: ReactNode }>

/** The checkout's form. Cash is the form's own action. Paying online opens Razorpay's window. */
export function CheckoutForm({ children, label }: Props) {
  const [step, setStep] = useState<Step>("ready")
  // A transition sends an error of the server's to the checkout's error page.
  const [, startTransition] = useTransition()
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (BACK.includes(step)) button.current?.focus()
  }, [step])

  /** Razorpay's window says that the shopper paid. The server asks Razorpay itself. */
  function finish(claim: Claim) {
    setStep("confirming")
    startTransition(async () => {
      // A placed order opens its own page. Without one, the answer says why.
      setStep(await finishPayment(claim))
    })
  }

  /** The press of the button. */
  function submit(event: SubmitEvent<HTMLFormElement>) {
    const form = new FormData(event.currentTarget)
    // Cash needs no window. The form's action takes it, with or without this code.
    if (form.get("payment") !== RAZORPAY) return
    event.preventDefault()
    setStep("opening")
    startTransition(async () => {
      // The script and the payment's start don't wait for each other.
      const [loaded, handoff] = await Promise.all([loadRazorpay(), startPayment(form)])
      if (!loaded || !handoff) return setStep("blocked")
      setStep("paying")
      // A window that closes after a payment leaves the payment's own words.
      const closed = () => setStep((now) => (now === "paying" ? "closed" : now))
      openRazorpay(handoff, finish, closed)
    })
  }

  const words = WORDS[step]
  return (
    <form
      action={placeOrder}
      onSubmit={submit}
      aria-labelledby="checkout-heading"
      className="group/checkout flex flex-col gap-10"
    >
      {children}
      {label ? (
        <div>
          <SubmitButton ref={button} disabled={BUSY.includes(step)} className={rowButton()}>
            {label}
          </SubmitButton>
          <div role="status">
            {words ? <p className="mt-4 rounded-sm bg-khadi p-4">{words}</p> : null}
          </div>
        </div>
      ) : null}
    </form>
  )
}
