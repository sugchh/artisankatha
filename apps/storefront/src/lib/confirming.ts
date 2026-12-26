import {
  REFUND_WORKING_DAYS,
  attemptMaySettle,
  formatINR,
  paidInCashSentence,
  type PaymentAttemptDTO,
} from "@artisankatha/shared"

import type { TimelineStepView } from "@/lib/order"

// The payment-confirming page, /order/confirmed/pending?attempt=<id> (ADR 0138): where an attempt
// stands for the shopper whose attempt it is, and while the payment may still become an order, a
// client island asks /api/attempts/<id> every three seconds for up to a minute. One reading of the
// attempt serves both: the page's words and the poll's answer come from the same outcome, so every
// outcome that stops the poll has words of its own and the page never loads into another poll.
// A payment that may still become an order (the shared rule, attemptMaySettle: holding, or
// expired but not given up) is confirming, here and at the checkout; an attempt with an order is
// placed, with its order's page, even while the store still takes its money (ADR 0190); a refund is
// refunding until Razorpay has made it, then refunded (one that Razorpay hasn't taken yet has words
// of its own while the store tries it again: ADR 0200); an attempt given up didn't complete; and one
// that isn't the shopper's, or doesn't exist, is missing. Every word the page and its island show is
// here, and none says the payment failed. The order's confirmation goes to the email of the shopper's
// account (ADR 0139), so the words that say where it goes name that address, or say "by email" when the
// page can't read it.

/** Where an attempt stands for its own shopper: what the page says, and whether the poll goes on. */
export type AttemptOutcome =
  | Readonly<{ kind: "confirming" }>
  | Readonly<{ kind: "placed"; orderPath: string }>
  | Readonly<{ kind: EndedKind }>
  | Readonly<{ kind: "missing" }>

/** A payment that ended without an order. */
type EndedKind = "refunding" | "refunded" | "unpaid"

/** What the poll is told: never the attempt itself. */
export type ConfirmingAnswer = Readonly<
  { state: "confirming" } | { state: "placed"; href: string } | { state: "ended" }
>

export const CONFIRMING_POLL = { intervalMs: 3_000, windowMs: 60_000 } as const

/** The query that names the page's attempt. */
export const ATTEMPT_PARAM = "attempt"

/** The page's address without an attempt. */
export const PENDING_PAGE_PATH = "/order/confirmed/pending"

/** The payment-confirming page of an attempt. */
export function confirmingPagePath(attemptId: string): string {
  return `${PENDING_PAGE_PATH}?${new URLSearchParams({ [ATTEMPT_PARAM]: attemptId })}`
}

/**
 * The cookie of a payment that Pay started (ADR 0204): its name, and the flags a browser keeps it under
 * for an hour. It holds the attempt's id and nothing about the shopper, so it outlives Sign out, and Sign
 * in reads it to say that the payment is being checked.
 */
export function payingCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_paying" : "ak_paying",
    options: { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 60 * 60 },
  } as const
}

/** An order's page, which the checkout opens too (lib/actions/checkout.ts). */
export function orderPagePath(orderId: string): string {
  return `/order/confirmed/${orderId}`
}

/** The page's heading while the payment is being confirmed. */
const CONFIRMING_HEADING = "We're confirming your payment"

/** The page's tab title while its heading is the confirming one; the root layout's template adds the store's name. */
export const CONFIRMING_TITLE = "Confirming your payment"

/** The page's heading once the attempt has become an order meanwhile. */
const PLACED_HEADING = "Your payment is through"

/** The pill over the heading while the payment may still complete. */
export const CONFIRMING_NOW = "Confirming now"

/** The way to help under every outcome. */
export const HELP_LINE = { lead: "Something not right?", link: "Help and contact" } as const

/** Each outcome's heading, the page's one h1. */
const HEADINGS: Readonly<Record<AttemptOutcome["kind"], string>> = {
  confirming: CONFIRMING_HEADING,
  placed: PLACED_HEADING,
  refunding: "We're refunding this payment",
  refunded: "We've refunded this payment",
  unpaid: "This payment didn't complete",
  missing: "This payment isn't in this account",
}

/** The outcome's heading. */
export function headingOf(outcome: AttemptOutcome): string {
  return HEADINGS[outcome.kind]
}

/** The page's tab title for the outcome: its heading, or a shorter one while the payment is confirmed. */
export function titleOf(outcome: AttemptOutcome): string {
  return outcome.kind === "confirming" ? CONFIRMING_TITLE : headingOf(outcome)
}

/**
 * The page's opening sentence while the payment is being confirmed: the amount reached the store,
 * and an email follows either way.
 */
export function confirmingLead(attempt: PaymentAttemptDTO): string {
  return `Your payment of ${formatINR(attempt.amount_paise)} reached us. We're making sure it's complete, and we'll email you either way.`
}

/** Where the order's email goes, beside the words from 768 px: the account's address. */
export function emailNote(email: string): Readonly<{ title: string; body: string }> {
  return { title: `The email goes to ${email}`, body: "It carries a link to your order." }
}

/**
 * The phone's three-step tracker while the payment is being confirmed, drawn by the order timeline:
 * its last step names the address the order's copy goes to, or says "by email" without one.
 */
export function confirmingSteps(email: string | null): TimelineStepView[] {
  return [
    {
      key: "paid",
      name: "Payment reached us",
      // The lead above says the amount.
      detail: "Paid online",
      state: "done",
    },
    {
      // The poll may have stopped, and the store goes on confirming; paying again is what a
      // shopper left waiting must not do.
      key: "confirming",
      name: "Confirming it now",
      detail: "No need to pay again",
      state: "current",
    },
    {
      key: "opens",
      name: "Your order opens",
      detail: `With its number, and a copy ${email ? `to ${email}` : "by email"}`,
      state: "upcoming",
    },
  ]
}

/**
 * What the page says of an attempt that became an order before the page was read, and its way
 * there: the confirmation email's button opens the order too.
 */
export const PLACED_WORDS = {
  sentence: "Your order is placed. The confirmation email carries its link.",
  link: "See your order",
} as const

/** What the page says of an attempt that isn't the signed-in shopper's, or doesn't exist. */
export const MISSING_SENTENCE = "If you paid from another account, sign in with that one to see it."

/** The account's orders, where an order shows once it is placed. */
const YOUR_ORDERS = { label: "Your orders", href: "/account" } as const

/** One line of the poll's: its words, and the way to Your orders inside them when it names it. */
export type PollLine = Readonly<{
  before: string
  link: Readonly<{ label: string; href: string }> | null
  after: string
}>

/**
 * The poll's one line: while it asks, once the minute is over, and as it moves to the order. The
 * first two say where to look for the order once the page is closed or stops asking.
 */
export const CONFIRMING_WORDS = {
  waiting: {
    before:
      "This page opens your order by itself as soon as we've confirmed it. If you close it, look in",
    link: YOUR_ORDERS,
    after: "later.",
  },
  timedOut: {
    before: "It can take a few minutes. Reload this page to check, or look in",
    link: YOUR_ORDERS,
    after: "later.",
  },
  opening: { before: `${PLACED_HEADING}. Opening your order.`, link: null, after: "" },
} as const satisfies Record<string, PollLine>

/**
 * What a payment that ended without an order says under its heading: what happens to the money,
 * with the amount where it goes back, never that it failed. A refund is being made until Razorpay
 * has made it, and the refund's email says why; so does the page to a shopper who chose cash after paying
 * (ADR 0205). While Razorpay hasn't taken it, no day is promised.
 */
export function endedNotice(kind: EndedKind, attempt: PaymentAttemptDTO): string {
  const amount = formatINR(attempt.amount_paise)
  const inCash = attempt.refund_reason === "paid_in_cash_instead"
  switch (kind) {
    case "refunding": {
      if (attempt.refund_delayed) {
        return `Your refund of ${amount} is taking longer than usual. We're on it, and we'll email you when it goes.`
      }
      const goes = inCash
        ? `${paidInCashSentence(attempt.amount_paise)} It goes`
        : `It couldn't become an order, so ${amount} goes`
      return `${goes} back to the account you paid from. You'll have it within ${REFUND_WORKING_DAYS}. We'll email you the details.`
    }
    case "refunded": {
      const went = inCash
        ? `You chose cash on delivery after paying online, so your ${amount} online payment went`
        : `It couldn't become an order, so ${amount} went`
      return `${went} back to the account you paid from. Your bank may take ${REFUND_WORKING_DAYS} to show it.`
    }
    case "unpaid":
      return `If any money left your account, it comes back within ${REFUND_WORKING_DAYS}.`
  }
}

/** The route handler the poll asks, for one attempt. */
export function confirmingPollPath(attemptId: string): string {
  return `/api/attempts/${encodeURIComponent(attemptId)}`
}

/** Where the attempt its shopper may read stands, or "missing" for none. */
export function attemptOutcome(attempt: PaymentAttemptDTO | null): AttemptOutcome {
  if (!attempt) return { kind: "missing" }
  if (attempt.order) return { kind: "placed", orderPath: orderPagePath(attempt.order.id) }
  if (attemptMaySettle(attempt)) return { kind: "confirming" }
  switch (attempt.status) {
    case "converted":
      return { kind: "missing" }
    case "refund_pending":
    case "refund_failed":
      return { kind: "refunding" }
    case "refunded":
      return { kind: "refunded" }
    default:
      return { kind: "unpaid" }
  }
}

/** What the poll is told about an outcome. */
export function confirmingAnswer(outcome: AttemptOutcome): ConfirmingAnswer {
  if (outcome.kind === "confirming") return { state: "confirming" }
  if (outcome.kind === "placed") return { state: "placed", href: outcome.orderPath }
  return { state: "ended" }
}
