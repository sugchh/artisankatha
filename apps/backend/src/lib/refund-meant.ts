import { RAZORPAY, type Paise } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import { redisClient } from "./redis"
import { leftOf, type PaymentMoney } from "./refunds-owed"

// Whether the operator means a refund that a rule has a doubt about (ADR 0198). They are asked once: the
// first press sends nothing and says every doubt there is, and the next one for the same payment and
// amount goes when it carries a refund reason. A rule is one more `Doubt` in the list of a press.

/** Why a refund may not be meant, as one rule has it. */
export type Doubt = Readonly<{
  /** The rule's own name, by which the store knows that the operator has read of it. */
  rule: string
  /** What the operator reads of it. */
  reason: string
  /** How they go on when they mean the refund and no other rule has a doubt. */
  goOn: string
}>

type Payment = PaymentMoney & Readonly<{ id: string; provider_id: string }>

/** How long the operator has to say that a refund is meant. */
export const MEANT_FOR_MS = 60 * 60_000

/** With what the payment has left: once a refund of it has gone, the same amount is another refund. */
const keyOf = (payment: Payment, amount: Paise) =>
  `refund-doubts:${payment.id}:${leftOf(payment)}:${amount}`

/** Notes that the operator reads of these doubts now. When that fails, they read of them once more. */
export async function noteDoubts(
  payment: Payment,
  amount: Paise,
  doubts: readonly Doubt[]
): Promise<void> {
  if (doubts.length === 0) return
  const key = keyOf(payment, amount)
  const rules = doubts.map(({ rule }) => rule)
  await redisClient()
    .multi()
    .sadd(key, ...rules)
    .pexpire(key, MEANT_FOR_MS)
    .exec()
}

/** What the operator reads of some doubts, all of them at once. */
export function inWords(doubts: readonly Doubt[], byHand: boolean): string {
  // The operator sends a cash refund before the press, which only writes it down.
  const nothing = byHand ? "Nothing was written down." : "Nothing was sent."
  const goOn =
    doubts.length === 1
      ? doubts[0]!.goOn
      : "If you mean it all the same, choose a refund reason and press Refund again."
  return [nothing, ...doubts.map(({ reason }) => reason), goOn].join(" ")
}

/**
 * Stops a refund that rules have doubts about, until a press with a refund reason comes from an operator
 * who has read every one of them.
 */
export async function refuseUnmeant(
  payment: Payment,
  amount: Paise,
  refundReason: string | undefined,
  doubts: readonly Doubt[]
): Promise<void> {
  if (doubts.length === 0) return
  const read = await redisClient().smembers(keyOf(payment, amount))
  if (refundReason && doubts.every(({ rule }) => read.includes(rule))) return
  await noteDoubts(payment, amount, doubts)
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    inWords(doubts, payment.provider_id !== RAZORPAY)
  )
}
