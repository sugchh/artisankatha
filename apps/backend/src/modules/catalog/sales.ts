import type { CatalogSoldDTO } from "@artisankatha/shared"
import { OrderStatus } from "@medusajs/framework/utils"

import type { Query } from "../../lib/warehouse"
import { typeKeyOf } from "./shape"

// How many pieces the store sold lately, of each craft and each item type: what puts them in order
// on every list a shopper browses, the most sold first. It is counted from Medusa's own orders,
// with no tracking of shoppers, and kept with the catalogue's copy (load.ts). The numbers are the
// owner's business: the resolver sorts by them, and no answer carries one.

/** A store with no sale to count, or one whose orders can't be read. */
export const NOTHING_SOLD: CatalogSoldDTO = { craft: {}, type: {} }

/** How far back a sale counts: 90 days, in milliseconds. */
const SALES_WINDOW = 90 * 24 * 60 * 60 * 1000

/** How many orders one read takes, so no read holds every order of the 90 days. */
const ORDERS_AT_ONCE = 500

/** What the count reads of an order's line: its quantities, and its piece as it is today. */
type SoldLine = Readonly<{
  quantity: number
  detail?: Readonly<{
    return_received_quantity?: number | null
    return_dismissed_quantity?: number | null
  }> | null
  product?: Readonly<{
    type?: Readonly<{ value: string }> | null
    product_details?: Readonly<{ craft_key?: string | null }> | null
  }> | null
}>

function add(counts: Record<string, number>, key: string | null | undefined, pieces: number) {
  if (key) counts[key] = (counts[key] ?? 0) + pieces
}

/**
 * How many pieces the store sold in the last 90 days, of each craft by its handle and of each item
 * type by its key. An order counts from the moment it is placed, however it is paid. A cancelled
 * order and a draft one don't count, and neither does a piece that came back: Medusa counts one it
 * took back into stock as received, and one too damaged to sell again as dismissed. A piece counts
 * for the craft and the type it has today, unpublished since or not, and one deleted since for
 * none. The orders come a page at a time, each page past the last one's id, so an order placed or
 * cancelled meanwhile moves no page.
 */
export async function soldLately(query: Query): Promise<CatalogSoldDTO> {
  const since = new Date(Date.now() - SALES_WINDOW)
  const sold: CatalogSoldDTO = { craft: {}, type: {} }
  let lastId = ""
  let read: number
  do {
    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "items.quantity",
        "items.detail.return_received_quantity",
        "items.detail.return_dismissed_quantity",
        "items.product.type.value",
        "items.product.product_details.craft_key",
      ],
      filters: {
        id: { $gt: lastId },
        created_at: { $gte: since },
        status: { $ne: OrderStatus.CANCELED },
        is_draft_order: false,
      },
      pagination: { take: ORDERS_AT_ONCE, order: { id: "ASC" } },
    })
    const lines = orders.flatMap((order) => (order.items ?? []) as readonly SoldLine[])
    for (const { quantity, detail, product } of lines) {
      const kept =
        quantity -
        (detail?.return_received_quantity ?? 0) -
        (detail?.return_dismissed_quantity ?? 0)
      add(sold.craft, product?.product_details?.craft_key, kept)
      add(sold.type, product?.type && typeKeyOf(product.type), kept)
    }
    lastId = orders.at(-1)?.id ?? lastId
    read = orders.length
  } while (read === ORDERS_AT_ONCE)
  return sold
}
