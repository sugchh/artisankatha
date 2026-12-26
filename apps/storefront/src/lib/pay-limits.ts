import {
  BUSINESS,
  ONLINE_PIECES_RULE,
  fitsOneOnlineOrder,
  onlineClosedSentence,
  type OnlineClosed,
} from "@artisankatha/shared"

// The limits on one account (ADR 0195) as the bag and the checkout say them before a press of Pay. The
// backend refuses the press by the same numbers, which are the business record's.

/**
 * What a bag with more pieces than one online order can have does next, or null while it fits: the rule,
 * then what to take out. The whole bag can go in cash while cash on delivery is offered for it.
 */
export function manyPieces(
  count: number,
  cashOffered: boolean
): Readonly<{ lead: string; rest: string }> | null {
  if (fitsOneOnlineOrder(count)) return null
  const over = count - BUSINESS.pay_limits.online_pieces
  const next = `Your bag has ${count}, so take ${over} out and order ${over === 1 ? "it" : "them"} once this one is placed.`
  const cash = cashOffered ? ` Or choose cash on delivery for all ${count}.` : ""
  return { lead: ONLINE_PIECES_RULE, rest: `${next}${cash}` }
}

/**
 * A payment of the shopper's own is open (ADR 0204). It closes nothing before a press: the bag it is for
 * answers it, and nobody can tell here which bag that is. A press for another bag is refused.
 */
export type PaymentOpen = Readonly<{ reason: "payment_open" }>

/**
 * Why the shopper can't pay online for the bag just now, or null while they can. An account's own limit
 * comes first: taking pieces out doesn't open it.
 */
export function onlineClosedWords(
  count: number,
  closed: OnlineClosed | PaymentOpen | null,
  now: Date
): string | null {
  if (closed && closed.reason !== "payment_open") return onlineClosedSentence(closed, now)
  const many = manyPieces(count, false)
  return many && `${many.lead} ${many.rest}`
}
