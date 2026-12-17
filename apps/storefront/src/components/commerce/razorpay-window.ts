import type { Claim, Handoff } from "@/lib/razorpay"

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js"

type Options = Handoff &
  Readonly<{
    name: string
    theme: Readonly<{ color: string }>
    /** The seconds after which the window closes itself: the hold's (ADR 0137). */
    timeout: number
    handler: (claim: Claim) => void
    modal: Readonly<{ ondismiss: () => void }>
  }>

declare global {
  interface Window {
    Razorpay?: new (options: Options) => { open: () => void }
  }
}

let loading: Promise<boolean> | undefined

/** Fetches Razorpay's script on the first call. Answers false when the browser can't have it. */
export function loadRazorpay(): Promise<boolean> {
  loading ??= new Promise((resolve) => {
    const script = document.createElement("script")
    const done = () => {
      const loaded = window.Razorpay !== undefined
      if (!loaded) {
        // The next press tries again.
        loading = undefined
        script.remove()
      }
      resolve(loaded)
    }
    script.src = SCRIPT
    script.onload = done
    script.onerror = done
    document.head.append(script)
  })
  return loading
}

/**
 * Opens Razorpay's window over the page, for as long as the payment hold has left, so that nobody
 * pays after the pieces are let go. Razorpay calls `paid` after a payment, or `closed`.
 */
export function openRazorpay(
  handoff: Handoff,
  secondsLeft: number,
  paid: (claim: Claim) => void,
  closed: () => void
): void {
  if (!window.Razorpay) throw new Error("Razorpay's script didn't load.")
  // The theme's colour for the one action, read from the page, so that it's written down once.
  // theme.css writes it on :root whether a class uses it or not.
  const color = getComputedStyle(document.documentElement)
    .getPropertyValue("--color-primary")
    .trim()
  new window.Razorpay({
    ...handoff,
    name: "ArtisanKatha",
    theme: { color },
    // Razorpay takes whole seconds, at least one.
    timeout: Math.max(1, secondsLeft),
    handler: paid,
    modal: { ondismiss: closed },
  }).open()
}
