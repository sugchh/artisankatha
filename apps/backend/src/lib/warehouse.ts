import type { RemoteQueryFunction } from "@medusajs/framework/types"

// The store's warehouse: its first stock location. setup-store makes one when the store has none,
// and production uses the one the operator entered in Admin. The publish gate checks each
// variant's stock there, the seed stocks its pieces there, GST compares its state with the
// delivery's, and every delivery promise starts at its PIN code, so every reader finds it the same
// way, by this one read.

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

/** The warehouse's id, its name and its PIN code, where every parcel starts, or null without one. */
export async function findWarehousePin(
  query: Query
): Promise<Readonly<{ id: string; name: string; pin: string | null }> | null> {
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "address.postal_code"],
    pagination: WAREHOUSE_FIRST,
  })
  const warehouse = data[0]
  if (!warehouse) return null
  return { id: warehouse.id, name: warehouse.name, pin: warehouse.address?.postal_code ?? null }
}
