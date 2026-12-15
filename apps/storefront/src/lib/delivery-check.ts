import { deliveryWindowSentence, formatDayWithWeekday, type PincodeDTO } from "@artisankatha/shared"

import type { NoticeKind } from "@/components/ui/notice"

// The delivery check's words: a rule over the PIN code route's answer, so the Server Function reads
// and then calls it, and the words are tested without a backend. The checkout's answer for a PIN
// code opens with the same two sentences, and reads a PIN code nobody serves by the same rule
// (lib/checkout.ts). The fee is lib/delivery.ts's.

/**
 * How an answer reads, as the notice it shows in: the piece reaches the PIN, reaches it without
 * cash, can't, or a plain word.
 */
export type DeliveryTone = NoticeKind

/**
 * Whether the PIN code route refuses the PIN code: not served, and no reason given. Every other
 * answer that isn't served names cash's reason: a courier that can't be asked about cash on
 * delivery (serviceability_unavailable), or, while it can't be asked, a bag the cash rules refuse
 * (cod_disabled, piece_not_eligible, order_over_limit). The checkout says those as it says the same
 * outage for paying online, a served PIN code whose date follows, never a PIN code to give up on.
 * A piece's page asks as for paying online, which an outage leaves open.
 */
export function notServed(answer: PincodeDTO): boolean {
  return !answer.serviceable && answer.cod_reason === null
}

/** The answer for a PIN code nobody serves, on a piece's page and at the checkout. */
export function notServedSentence(pincode: string): string {
  return `We can't deliver to ${pincode} yet. Try another PIN code.`
}

/** That a PIN code is served, which every answer that isn't a refusal opens with. */
export function servedSentence(pincode: string): string {
  return `We deliver to ${pincode}.`
}

/**
 * The check's answer: the last day of the window when the courier gave one, with cash on delivery
 * for a piece that takes it, and a warning when that piece's cash doesn't reach the PIN code; a
 * PIN code nobody serves; and, while the courier can't be asked, that it is served and the date
 * follows, in the checkout's own sentence, with nothing said about cash, which is then unknown.
 */
export function deliveryMessage(
  pincode: string,
  answer: PincodeDTO,
  codEligible: boolean
): Readonly<{ tone: DeliveryTone; text: string }> {
  if (notServed(answer)) return { tone: "danger", text: notServedSentence(pincode) }
  if (!answer.promise) {
    return { tone: "info", text: `${servedSentence(pincode)} ${deliveryWindowSentence(null)}` }
  }
  const by = formatDayWithWeekday(answer.promise.window_end)
  if (codEligible && !answer.cod_available) {
    return {
      tone: "warning",
      text: `Reaches ${pincode} by ${by}, but cash on delivery isn't available there.`,
    }
  }
  const cash = codEligible ? " Cash on delivery is available there." : ""
  return { tone: "success", text: `Reaches ${pincode} by ${by}.${cash}` }
}
