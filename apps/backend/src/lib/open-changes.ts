import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  Modules,
  OrderChangeStatus,
  OrderChangeType,
} from "@medusajs/framework/utils"

import { assertHeld } from "./lease"
import { isEmpty, type ReceiptRow } from "./received-returns"

// A change of an order that the operator began in Admin and neither confirmed nor cancelled. Medusa
// takes no other change meanwhile, and writes a parcel's fulfilment, its leaving and its arrival as a
// change each. So what a parcel does waits for it (ADR 0192). A receive with no piece in it is the one
// that nothing waits for: whoever writes on the order closes it first (ADR 0197).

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

type OpenChange = ReceiptRow &
  Readonly<{
    id: string
    change_type: string | null
    actions?: readonly (Readonly<{ amount?: unknown }> | null)[] | null
  }>

/** The changes of an order that Medusa has open: it takes no other until they are confirmed. */
export async function openChanges(
  container: MedusaContainer,
  orderId: string
): Promise<OpenChange[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order_change",
    fields: ["id", "change_type", "actions.action", "actions.amount"],
    filters: {
      order_id: orderId,
      status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
    },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data as unknown as OpenChange[]
}

/** Whether a change is a receive with no piece in it, which nothing waits for. */
export const isEmptyReceive = (change: OpenChange): boolean =>
  change.change_type === OrderChangeType.RETURN_RECEIVE && isEmpty(change)

/**
 * Closes the receive that an order has open with no piece in it, as Medusa's own Cancel of a receive
 * does, and answers what is open besides. Its caller holds the lock of the order's refunds, which typing
 * a piece waits for too (wait-for-refunds.ts), so what is empty here is still empty as it is closed.
 */
export async function closeEmptyReceive(
  container: MedusaContainer,
  orderId: string
): Promise<OpenChange[]> {
  const open = await openChanges(container, orderId)
  const empty = open.filter(isEmptyReceive).map(({ id }) => id)
  if (empty.length > 0) {
    assertHeld()
    await container.resolve(Modules.ORDER).softDeleteOrderChanges(empty)
  }
  return open.filter((change) => !isEmptyReceive(change))
}

/** What an order has open, as the operator knows it ("an edit"), or null. */
export async function openChangeOf(
  container: MedusaContainer,
  orderId: string
): Promise<string | null> {
  const [open] = await openChanges(container, orderId)
  return open ? (KINDS[open.change_type ?? ""] ?? "a change") : null
}
