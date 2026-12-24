import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import {
  ApplicationMethodAllocation,
  ApplicationMethodType,
  ChangeActionType,
  ContainerRegistrationKeys,
  MathBN,
  Modules,
  OrderChangeStatus,
  PromotionType,
} from "@medusajs/framework/utils"

// The discount of an order that the operator edits (ADR 0194). Medusa keeps a line's discount as one
// amount for all its pieces, and an edit leaves that amount on however many stay: of three pieces of
// ₹999 at 12.5% off, one would then cost ₹624.38, and Admin offers ₹1,998 for the other two. What the
// shopper paid for the piece that stays is ₹874.13, so ₹1,748.25 is owed. The store writes each
// line's own part into the open edit, right after Medusa took the new number, so what Admin shows
// before the operator confirms, what the order then comes to and the refund that Admin offers are one
// sum. It is worked out from the line as it was bought, never from what an earlier edit left, so a
// piece that is added and taken out again leaves the order as it was. A piece that comes back in a
// return needs none of this: Medusa takes its part off itself.

/** A discount on a line, as Medusa keeps it: an amount in rupees off all the line's pieces. */
export type LineDiscount = Readonly<{
  amount: BigNumberInput
  code?: string | null
  promotion_id?: string | null
  description?: string | null
  provider_id?: string | null
  is_tax_inclusive?: boolean
}>

/** A line of an order as it was bought. */
export type BoughtLine = Readonly<{
  quantity: BigNumberInput
  adjustments?: readonly (LineDiscount | null)[] | null
}>

/** A promotion of an order, as far as an edit needs it. */
export type EditedPromotion = Readonly<{
  code?: string | null
  type?: string
  application_method?: Readonly<{
    type?: string
    allocation?: string | null
    max_quantity?: number | null
  }> | null
}>

/**
 * What the discounts of a line come to for another number of its pieces. The pieces that stay keep
 * what was taken off each of them. One that is added costs what the others do when the promotion is
 * a percentage, as far as the promotion goes. An amount off was for the order that was placed, so it
 * isn't given again.
 */
export function discountsOfPieces(
  { quantity, adjustments }: BoughtLine,
  pieces: BigNumberInput,
  promotions: readonly (EditedPromotion | null)[]
): (Omit<LineDiscount, "amount"> & Readonly<{ amount: number }>)[] {
  const [bought, now] = [Number(quantity), Number(pieces)]
  if (now === 0) return []
  return (adjustments ?? []).flatMap((discount) => {
    if (!discount) return []
    const { code, promotion_id, description, provider_id, is_tax_inclusive } = discount
    const promotion = promotions.find((one) => one?.code && one.code === code)
    const most = now > bought ? mostPieces(promotion, bought) : Infinity
    const [given, of] = [Math.min(now, most), Math.min(bought, most)]
    // Three times a third of it is all of it, so the product comes first.
    const amount = MathBN.div(MathBN.mult(discount.amount, given), of).toNumber()
    const kept = { code, promotion_id, description, provider_id, is_tax_inclusive }
    return [{ ...withoutGaps(kept), amount }]
  })
}

/**
 * On how many pieces of a line that grows a promotion gives its discount: a percentage on as many as
 * its maximum quantity, and any other on the ones that were bought. An amount is one of those, a Buy
 * X Get Y, whose free piece takes others to go with it, and one that is given once in an order, since
 * other lines may have had it.
 */
function mostPieces(promotion: EditedPromotion | null | undefined, bought: number): number {
  const { type, allocation, max_quantity } = promotion?.application_method ?? {}
  const grows =
    type === ApplicationMethodType.PERCENTAGE &&
    promotion?.type !== PromotionType.BUYGET &&
    allocation !== ApplicationMethodAllocation.ONCE
  return grows ? (max_quantity ?? Infinity) : bought
}

/** An object without what it has no value for: Medusa's row takes no null where it had none. */
const withoutGaps = <Row extends object>(row: Row) =>
  Object.fromEntries(Object.entries(row).filter(([, value]) => value != null)) as Partial<Row>

/** An action of an open edit, as far as this reads it. */
type EditAction = Readonly<{
  id: string
  action: string
  details?: Readonly<{ reference_id?: string; quantity?: BigNumberInput }> | null
}>

/** A row of a line that Medusa keeps for each version of its order. The first is the line as bought. */
type VersionRow = Readonly<{ item_id: string; version: number }>
type Rows<Row> = (
  filters: Readonly<{ item_id: readonly string[] }>,
  config: Readonly<{ order: Readonly<{ version: "ASC" }>; relations?: readonly string[] }>
) => Promise<(VersionRow & Row)[]>

/** Medusa's order module as it runs. Its type leaves out what it has for each of its records. */
type OrderRecords = Readonly<{
  listOrderItems: Rows<
    Readonly<{
      quantity: BigNumberInput
      /** Null for the line's own price, as every line is bought at. */
      unit_price?: BigNumberInput | null
      item: Readonly<{ unit_price: BigNumberInput }>
    }>
  >
  listOrderLineItemAdjustments: Rows<LineDiscount>
  updateOrderChangeActions: (
    rows: readonly Readonly<{ id: string; details: object }>[]
  ) => Promise<unknown>
}>

const orderRecords = (container: MedusaContainer) =>
  container.resolve(Modules.ORDER) as unknown as OrderRecords

/** These lines as they were bought, by their ids, with the price of a piece before its discount. */
export async function linesAsBought(
  container: MedusaContainer,
  item_id: readonly string[]
): Promise<ReadonlyMap<string, BoughtLine & Readonly<{ unit_price: BigNumberInput }>>> {
  const orders = orderRecords(container)
  const oldestFirst = { order: { version: "ASC" } } as const
  const [versions, discounts] = await Promise.all([
    orders.listOrderItems({ item_id }, { ...oldestFirst, relations: ["item"] }),
    orders.listOrderLineItemAdjustments({ item_id }, oldestFirst),
  ])
  return new Map(
    item_id.flatMap((id) => {
      const first = versions.find((row) => row.item_id === id)
      if (!first) return []
      const adjustments = discounts.filter(
        (row) => row.item_id === id && row.version === first.version
      )
      const unit_price = first.unit_price ?? first.item.unit_price
      return [[id, { quantity: first.quantity, unit_price, adjustments }]]
    })
  )
}

/**
 * Gives each line that an open edit changes its own part of its discount. Its caller holds the lock
 * that Medusa's workflows of an edit take, by the order's id.
 */
export async function shareEditedDiscounts(
  container: MedusaContainer,
  orderId: string
): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: changes } = await query.graph({
    entity: "order_change",
    fields: ["id", "actions.id", "actions.action", "actions.details"],
    filters: {
      order_id: orderId,
      status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
    },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const updates = (changes as unknown as { actions?: (EditAction | null)[] | null }[])
    .flatMap(({ actions }) => actions ?? [])
    .flatMap((action) => {
      const { reference_id, quantity } = action?.details ?? {}
      return action?.action === ChangeActionType.ITEM_UPDATE && reference_id && quantity != null
        ? [{ action, reference_id, quantity }]
        : []
    })
  if (updates.length === 0) return
  const [{ data: found }, bought] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        "promotions.code",
        "promotions.type",
        "promotions.application_method.type",
        "promotions.application_method.allocation",
        "promotions.application_method.max_quantity",
      ],
      filters: { id: orderId },
    }),
    linesAsBought(container, [...new Set(updates.map(({ reference_id }) => reference_id))]),
  ])
  const order = found[0] as unknown as
    Readonly<{ promotions?: readonly (EditedPromotion | null)[] | null }> | undefined
  const shared = updates.flatMap(({ action, reference_id, quantity }) => {
    const line = bought.get(reference_id)
    const adjustments = line ? discountsOfPieces(line, quantity, order?.promotions ?? []) : []
    return adjustments.length > 0
      ? [{ id: action.id, details: { ...action.details, adjustments } }]
      : []
  })
  if (shared.length > 0) await orderRecords(container).updateOrderChangeActions(shared)
}
