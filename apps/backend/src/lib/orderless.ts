import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import type { PaymentAttemptRow } from "../modules/checkout/attempt"

type Converted = Pick<PaymentAttemptRow, "id" | "status" | "order_id">

/**
 * The attempts that became an order which has no row any more (ADR 0167). Nothing in the store deletes an
 * order but Medusa, when it undoes one that it was making. One that was cancelled, or that the operator hid,
 * has its row.
 */
export async function findOrderless<Attempt extends Converted>(
  container: MedusaContainer,
  attempts: readonly Attempt[]
): Promise<Attempt[]> {
  const converted = attempts.filter(({ status, order_id }) => status === "converted" && order_id)
  if (converted.length === 0) return []
  const orders = await container
    .resolve(Modules.ORDER)
    .listOrders(
      { id: converted.map(({ order_id }) => order_id!) },
      { select: ["id"], withDeleted: true, take: converted.length }
    )
  const there = new Set(orders.map(({ id }) => id))
  return converted.filter(({ order_id }) => !there.has(order_id!))
}
