import { PAYMENT_HOLD_MINUTES, formatISTTime } from "@artisankatha/shared"

// The payment hold as the shopper meets it at the checkout (ADR 0137; DESIGN.md, Hold bar and
// Dialog): its words and its seconds. Nothing here reads the backend, so the checkout's island
// imports it as the server does.

// The hold's minutes as a number, so the words stay right if the minutes become one.
const MINUTES: number = PAYMENT_HOLD_MINUTES

/** The hold's length in words: "10 minutes", or "1 minute". */
const HOLD_LENGTH = MINUTES === 1 ? "1 minute" : `${MINUTES} minutes`

/** What pressing Pay does, said before the press, in the sentence with the terms over Pay. */
export const PAY_HOLD_NOTE = `When you press Pay, we hold your pieces for ${HOLD_LENGTH}.`

/**
 * The hold bar's words around its count of minutes and seconds: from 768 px one line, "We're
 * holding your pieces for 9:42 while you pay"; below it "Holding your pieces for 9:42" over the note.
 */
export const HOLD_BAR = {
  wide: { before: "We're holding your pieces for", after: "while you pay" },
  phone: { before: "Holding your pieces for", note: "Nobody else can buy them while you pay." },
} as const

/**
 * The hold is a time limit (WCAG 2.2.1), so a screen reader hears it run low: politely once two
 * minutes are left, and assertively once twenty seconds are.
 */
export const HOLD_WARNINGS = {
  polite: { atSeconds: 120, text: "2 minutes left to pay." },
  assertive: { atSeconds: 20, text: "20 seconds left to pay." },
} as const

/**
 * The dialog when the hold runs out: what happened, and that nothing was charged for a payment the
 * shopper didn't finish; that a payment made as time ran out needs nothing from them, and where its
 * email goes; and what trying again does.
 */
export function holdEnded(email: string) {
  return {
    title: `Your ${HOLD_LENGTH} ${MINUTES === 1 ? "is" : "are"} up`,
    lead: "We've let your pieces go back to the stall for other shoppers. If you didn't finish paying, nothing was charged.",
    rest: `If you paid just as time ran out, you don't need to do anything. We'll email ${email} within a few minutes.`,
    note: `Trying again holds whatever's still available for another ${HOLD_LENGTH}. Your bag is as you left it.`,
  } as const
}

/**
 * The hold's deadline in a sentence, as an IST time: what a screen reader hears at Pay, in place
 * of the bar's ticking count, which is hidden from it.
 */
export function holdSentence(expiresAt: string): string {
  return `We're holding your pieces until ${formatISTTime(new Date(expiresAt))}.`
}

/**
 * The whole seconds until a deadline, never below nought. The bar rounds up, so its count reaches
 * nought at the deadline itself; Pay's answer rounds down, so it never promises a second the
 * backend doesn't keep.
 */
export function secondsUntil(
  deadline: number,
  now: number,
  round: (seconds: number) => number = Math.ceil
): number {
  return Math.max(0, round((deadline - now) / 1000))
}

/**
 * The hold's whole seconds left at an instant on the storefront server's clock. The bar counts down
 * from it on the browser's own clock, and Razorpay's window closes by it, so a phone whose clock is
 * wrong still counts the hold the backend keeps.
 */
export function holdSecondsLeft(expiresAt: string, now: number): number {
  return secondsUntil(Date.parse(expiresAt), now, Math.floor)
}

/** The hold that a press of Pay started or reopened, as Pay's answer brings it to the checkout. */
export type PaymentHold = Readonly<{
  /** The payment attempt's id, which the confirm names. */
  id: string
  /** The whole seconds left as the server answered, which the bar counts down from. */
  seconds_left: number
  /** The deadline as a screen reader hears it: "We're holding your pieces until 2:32 pm." */
  hold: string
}>
