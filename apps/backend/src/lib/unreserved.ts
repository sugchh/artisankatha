import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import type { StockNeed } from "../modules/checkout/holds"

// Which pieces of an order nothing keeps for it (ADR 0172). Medusa reserves an order's pieces once,
// as it makes the order, and Create shipment then ships what is reserved. A piece that is neither
// reserved nor shipped can be sold to somebody else, and the order can't be shipped. Settle reserves
// the ones whose reservation was never made, the follow-up job reports the rest, and Create shipment
// refuses them, each by this one rule.
//
// Medusa deletes a reservation once its piece is shipped, cancelled or edited, and keeps the row. So
// a line with no row at all is one whose reservation a crash cut off.

/** What the rule reads of an order, as Query answers it. */
export type OrderStock = Readonly<{
  id: string
  status: string
  items?:
    | readonly (Readonly<{
        id: string
        title: string
        detail?: Readonly<{ quantity?: unknown; fulfilled_quantity?: unknown }> | null
        /** Null once the piece is deleted in Admin. */
        variant?: Readonly<{
          manage_inventory?: boolean | null
          allow_backorder?: boolean | null
          inventory_items?:
            | readonly (Readonly<{
                inventory_item_id: string
                required_quantity?: unknown
              }> | null)[]
            | null
        }> | null
      }> | null)[]
    | null
}>

/** A reservation as Medusa's inventory keeps it, deleted or not. */
export type ReservationRow = Readonly<{
  line_item_id?: string | null
  inventory_item_id: string
  quantity: unknown
  deleted_at?: Date | string | null
}>

/** A line of an order with something left to send that isn't reserved. */
export type UnreservedLine = Readonly<{
  line_item_id: string
  title: string
  /** Whether no reservation of it was ever made. */
  never: boolean
  /** What to reserve for it. */
  needs: readonly StockNeed[]
}>

/**
 * The lines of an order that stands with something left to send that isn't reserved, or not enough of
 * it. A reservation keeps a line when it would let the line ship, which Medusa reckons from the
 * reservations themselves (create-fulfillment, 2.23.1).
 */
export function unreservedLines(
  order: OrderStock,
  reservations: readonly ReservationRow[]
): UnreservedLine[] {
  if (order.status === "canceled") return []
  return (order.items ?? []).flatMap((item): UnreservedLine[] => {
    if (!item?.variant?.manage_inventory) return []
    const left = Number(item.detail?.quantity ?? 0) - Number(item.detail?.fulfilled_quantity ?? 0)
    if (left <= 0) return []
    const needs = (item.variant.inventory_items ?? []).flatMap((unit) =>
      unit
        ? [
            {
              inventory_item_id: unit.inventory_item_id,
              quantity: left * (Number(unit.required_quantity) || 1),
              allow_backorder: item.variant?.allow_backorder === true,
            },
          ]
        : []
    )
    const needed = new Map(needs.map((need) => [need.inventory_item_id, need.quantity]))
    const rows = reservations.filter(({ line_item_id }) => line_item_id === item.id)
    const live = rows.filter(({ deleted_at }) => !deleted_at)
    const kept =
      live.length > 0 &&
      live.every((row) => Number(row.quantity) >= (needed.get(row.inventory_item_id) ?? left))
    if (kept) return []
    return [{ line_item_id: item.id, title: item.title, never: rows.length === 0, needs }]
  })
}

/** What the rule reads of an order, for Query. */
const ORDER_STOCK_FIELDS = [
  "id",
  "status",
  "items.id",
  "items.title",
  "items.detail.quantity",
  "items.detail.fulfilled_quantity",
  "items.variant.manage_inventory",
  "items.variant.allow_backorder",
  "items.variant.inventory_items.inventory_item_id",
  "items.variant.inventory_items.required_quantity",
] as const

/**
 * Lets go of what is still reserved for pieces of an order that have been sent. Medusa ships a piece and
 * then deletes its reservation, so a backend that died between the two left it: the piece had gone, and
 * another of its kind couldn't be sold (ADR 0171).
 */
export async function releaseSent(container: MedusaContainer, orderId: string): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "items.id", "items.detail.quantity", "items.detail.fulfilled_quantity"],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const [order] = data as unknown as Pick<OrderStock, "items">[]
  const line_item_id = (order?.items ?? []).flatMap((item) => {
    const [all, sent] = [item?.detail?.quantity, item?.detail?.fulfilled_quantity].map(Number)
    return item && sent! > 0 && sent! >= all! ? [item.id] : []
  })
  if (line_item_id.length === 0) return
  const inventory = container.resolve(Modules.INVENTORY)
  const kept = await inventory.listReservationItems({ line_item_id })
  if (kept.length > 0) await inventory.deleteReservationItems(kept.map(({ id }) => id))
}

/** The unreserved lines of these orders, by the order's id. One that has none isn't there. */
export async function readUnreserved(
  container: MedusaContainer,
  orderIds: readonly string[]
): Promise<ReadonlyMap<string, readonly UnreservedLine[]>> {
  if (orderIds.length === 0) return new Map()
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [...ORDER_STOCK_FIELDS],
    filters: { id: [...orderIds] },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const orders = data as unknown as OrderStock[]
  const line_item_id = orders.flatMap(({ items }) =>
    (items ?? []).flatMap((item) => item?.id ?? [])
  )
  const reservations =
    line_item_id.length === 0
      ? []
      : await container.resolve(Modules.INVENTORY).listReservationItems(
          { line_item_id },
          {
            select: ["line_item_id", "inventory_item_id", "quantity", "deleted_at"] as never,
            withDeleted: true,
            take: null as never,
          }
        )
  return new Map(
    orders.flatMap((order) => {
      const lines = unreservedLines(order, reservations)
      return lines.length > 0 ? [[order.id, lines] as const] : []
    })
  )
}
