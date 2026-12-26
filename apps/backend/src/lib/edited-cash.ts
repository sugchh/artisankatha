import { BUSINESS, cashAllowed, formatINR } from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { paiseOf } from "./money"
import { PAYMENT_METHOD_FIELDS, paymentMethodOf } from "./order-view"

// An edit keeps a cash order within what cash on delivery goes up to (ADR 0208), as the checkout keeps
// a bag (ADR 0100): the courier collects what the order comes to (ADR 0192). It is refused as it is made,
// and again as it is confirmed. An order that is past the limit already can still be made smaller, so an
// edit that leaves it at no more than it comes to now goes through.

/** An order as this reads it: what it comes to now, beside its way to pay. */
type OrderRow = Parameters<typeof paymentMethodOf>[0] & Readonly<{ total: BigNumberInput }>

/**
 * Refuses an open edit that would take a cash order past the limit, in the operator's words. Its caller
 * has shared the edited lines' discounts, and holds the lock that Medusa's workflows of an edit take.
 */
export async function refuseOverCashLimit(
  container: MedusaContainer,
  orderId: string
): Promise<void> {
  const ahead = paiseOf((await container.resolve(Modules.ORDER).previewOrderChange(orderId)).total)
  if (cashAllowed(ahead)) return
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "total", ...PAYMENT_METHOD_FIELDS],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as OrderRow
  if (paymentMethodOf(order) !== "cod" || ahead <= paiseOf(order.total)) return
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    `This order would come to ${formatINR(ahead)}. Cash on delivery goes up to ` +
      `${formatINR(BUSINESS.cod.max_order_paise)}. Have the shopper order the rest online.`
  )
}
