import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

/** Medusa's order module with what its types leave out. */
type Orders = {
  listOrderSummaries: (of: { order_id: string; version: number }) => Promise<unknown[]>
  updateOrderTransactions: (rows: { id: string; version: number }[]) => Promise<unknown>
  softDeleteOrderTransactions: (ids: string[]) => Promise<unknown>
}

/**
 * Removes transactions of an order, and their amounts from its summary. Medusa keeps a summary for each
 * version of an order and takes the amount off that of the transaction's own, which the order may have
 * left behind, so each is moved to the order's version first.
 */
export async function removeTransactions(
  container: MedusaContainer,
  { version }: Readonly<{ version: number }>,
  ids: readonly string[]
): Promise<void> {
  if (ids.length === 0) return
  const orders = container.resolve(Modules.ORDER) as unknown as Orders
  await orders.updateOrderTransactions(ids.map((id) => ({ id, version })))
  await orders.softDeleteOrderTransactions([...ids])
}

/** Whether Medusa has more than the one summary of an order as it is now that it goes by. */
export async function hasTwoSummaries(
  container: MedusaContainer,
  { id, version }: Readonly<{ id: string; version: number }>
): Promise<boolean> {
  const orders = container.resolve(Modules.ORDER) as unknown as Orders
  return (await orders.listOrderSummaries({ order_id: id, version })).length > 1
}
