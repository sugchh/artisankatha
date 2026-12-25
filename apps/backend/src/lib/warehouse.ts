import type { RemoteQueryFunction } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

// The store's warehouse: its first stock location. setup-store makes one when the store has none,
// and production uses the one the operator entered in Admin. The publish gate checks each
// variant's stock there, the seed stocks its pieces there, GST compares its state with the
// delivery's, and every delivery promise starts at its PIN code, so every reader finds it the same
// way, by this one read.

/** Query's callable surface, without its symbol-keyed extras: what every reader of the store takes. */
export type Query = Omit<RemoteQueryFunction, symbol>

/** The order that finds the warehouse among the stock locations: the first made. */
export const WAREHOUSE_FIRST = { order: { created_at: "ASC" }, take: 1 } as const

/**
 * The warehouse as its readers need it: its id and name, and its address's state as the address
 * keeps it ("in-wb") and its PIN code, where every parcel starts, each null while it has none.
 */
export type Warehouse = Readonly<{
  id: string
  name: string
  address: Readonly<{ province: string | null; postal_code: string | null }>
}>

/** The warehouse, or null while the store has no stock location. */
export async function findWarehouse(query: Query): Promise<Warehouse | null> {
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "address.province", "address.postal_code"],
    pagination: WAREHOUSE_FIRST,
  })
  const [warehouse] = data
  if (!warehouse) return null
  return {
    id: warehouse.id,
    name: warehouse.name,
    address: {
      province: warehouse.address?.province ?? null,
      postal_code: warehouse.address?.postal_code ?? null,
    },
  }
}

/** The state every parcel starts from, which GST compares with the delivery's (ADR 0117). */
export async function warehouseProvince(query: Query): Promise<string> {
  const province = (await findWarehouse(query))?.address.province
  if (province) return province
  throw new MedusaError(
    MedusaError.Types.UNEXPECTED_STATE,
    "The warehouse has no state, so the place of supply can't be compared with it"
  )
}

/** The warehouse's id, or null while the store has no stock location. */
export async function findWarehouseId(query: Query): Promise<string | null> {
  return (await findWarehouse(query))?.id ?? null
}
