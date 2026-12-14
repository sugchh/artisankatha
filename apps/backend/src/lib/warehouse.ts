import type { RemoteQueryFunction } from "@medusajs/framework/types"

// The store's warehouse: its first stock location. setup-store makes one when the store has none,
// and production uses the one the operator entered in Admin. The publish gate checks each
// variant's stock there, the seed stocks its pieces there, and GST compares its state with the
// delivery's, so every reader finds it the same way, by this one read.

type Query = Omit<RemoteQueryFunction, symbol>

/** The order that finds the warehouse among the stock locations: the first made. */
export const WAREHOUSE_FIRST = { order: { created_at: "ASC" }, take: 1 } as const

/** The warehouse's id, or null while the store has no stock location. */
export async function findWarehouseId(query: Query): Promise<string | null> {
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["id"],
    pagination: WAREHOUSE_FIRST,
  })
  return data[0]?.id ?? null
}

/** The warehouse's state as its address keeps it ("in-wb"), or null while it has none. */
export async function findWarehouseProvince(query: Query): Promise<string | null> {
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["address.province"],
    pagination: WAREHOUSE_FIRST,
  })
  return data[0]?.address?.province ?? null
}
