import type { MedusaContainer } from "@medusajs/framework/types"
import { OrderChangeType } from "@medusajs/framework/utils"

import { openChanges } from "./order-refunds"

// A change of an order that the operator began in Admin and neither confirmed nor cancelled. Medusa
// takes no other change meanwhile, and writes a parcel's fulfilment, its leaving and its arrival as a
// change each. So what a parcel does waits for it (ADR 0192).

/**
 * The store's own, open for the moment that a refund is written on its order. Under the lock of the
 * order's refunds it is one whose backend died, which `finishRefunds` finishes.
 */
export const A_REFUND = "a refund"

/** What the operator knows each kind by. */
const KINDS: Readonly<Record<string, string>> = {
  [OrderChangeType.EDIT]: "an edit",
  [OrderChangeType.RETURN_REQUEST]: "a return",
  [OrderChangeType.RETURN_RECEIVE]: "a return",
  [OrderChangeType.CLAIM]: "a claim",
  [OrderChangeType.EXCHANGE]: "an exchange",
  transfer: "a transfer to another customer",
  [OrderChangeType.CREDIT_LINE]: A_REFUND,
}

/** What an order has open, as the operator knows it ("an edit"), or null. */
export async function openChangeOf(
  container: MedusaContainer,
  orderId: string
): Promise<string | null> {
  const [open] = await openChanges(container, orderId)
  return open ? (KINDS[open.change_type ?? ""] ?? "a change") : null
}
