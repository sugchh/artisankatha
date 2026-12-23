import type {
  BigNumberInput,
  IOrderModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import {
  ApplicationMethodType,
  ChangeActionType,
  ContainerRegistrationKeys,
  MathBN,
  Modules,
  OrderChangeStatus,
} from "@medusajs/framework/utils"

// The discount of an order that the operator edits (ADR 0173). Medusa keeps a line's discount as one
// amount for all its pieces, and an edit leaves that amount on however many stay: of three pieces of
// ₹999 at 12.5% off, one would then cost ₹624.38, and Admin offers ₹1,998 for the other two. What the
// shopper paid for the piece that stays is ₹874.13, so ₹1,748.25 is owed. The store writes each
// line's own part into the open edit, right after Medusa took the new number, so what Admin shows
// before the operator confirms, what the order then comes to and the refund that Admin offers are one
// sum. A piece that comes back in a return needs none of this: Medusa takes its part off itself.

/** A discount on a line, as Medusa keeps it: an amount in rupees off all the line's pieces. */
export type LineDiscount = Readonly<{
  amount: BigNumberInput
  code?: string | null
  promotion_id?: string | null
  description?: string | null
  provider_id?: string | null
  is_tax_inclusive?: boolean
}>

/** A line of an order before its edit. */
export type EditedLine = Readonly<{
  quantity: BigNumberInput
  adjustments?: readonly (LineDiscount | null)[] | null
}>

/** A promotion of an order, as far as an edit needs it. */
export type EditedPromotion = Readonly<{
  code?: string | null
  application_method?: Readonly<{ type?: string }> | null
}>

/**
 * What the discounts of a line come to for another number of its pieces. The pieces that stay keep
 * what was taken off each of them. One that is added costs what the others do when the promotion is
 * a percentage. An amount off was for the order that was placed, so it isn't given again.
 */
export function discountsOfPieces(
  { quantity: before, adjustments }: EditedLine,
  quantity: BigNumberInput,
  promotions: readonly (EditedPromotion | null)[]
): (Omit<LineDiscount, "amount"> & Readonly<{ amount: number }>)[] {
  const pieces = Number(quantity)
  if (pieces === 0) return []
  return (adjustments ?? []).flatMap((discount) => {
    if (!discount) return []
    const { code, promotion_id, description, provider_id, is_tax_inclusive } = discount
    const promotion = promotions.find((one) => one?.code && one.code === code)
    const grows = promotion?.application_method?.type === ApplicationMethodType.PERCENTAGE
    const counted = pieces <= Number(before) || grows ? quantity : before
    // Three times a third of it is all of it, so the product comes first.
    const amount = MathBN.div(MathBN.mult(discount.amount, counted), before).toNumber()
    const kept = { code, promotion_id, description, provider_id, is_tax_inclusive }
    return [{ ...withoutGaps(kept), amount }]
  })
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

/** Medusa's order module as it runs. Its type leaves out what it has for each of its records. */
type OrderChanges = Pick<IOrderModuleService, "previewOrderChange"> &
  Readonly<{
    updateOrderChangeActions: (
      rows: readonly Readonly<{ id: string; details: object }>[]
    ) => Promise<unknown>
  }>

/** How long this waits for a change to the same order, and how long a dead one's lock lasts. */
const ORDER_LOCK = { timeout: 5, expire: 10 } as const

/**
 * Gives each line that an open edit changes its own part of its discount, and answers the order as the
 * edit would leave it, in the shape that Medusa's routes of an edit answer. It holds the lock that
 * those routes take, by the order's id.
 */
export async function shareEditedDiscounts(container: MedusaContainer, orderId: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const orders = container.resolve(Modules.ORDER) as unknown as OrderChanges
  return container.resolve(Modules.LOCKING).execute(
    orderId,
    async () => {
      const [{ data: found }, { data: changes }] = await Promise.all([
        query.graph({
          entity: "order",
          fields: [
            "items.id",
            "items.quantity",
            "items.adjustments.*",
            "promotions.code",
            "promotions.application_method.type",
          ],
          filters: { id: orderId },
        }),
        query.graph({
          entity: "order_change",
          fields: ["id", "actions.id", "actions.action", "actions.details"],
          filters: {
            order_id: orderId,
            status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
          },
        }),
      ])
      // Typed by hand, so the code reads the same with or without Medusa's generated types.
      const order = found[0] as unknown as
        | Readonly<{
            items?: readonly ((EditedLine & Readonly<{ id: string }>) | null)[] | null
            promotions?: readonly (EditedPromotion | null)[] | null
          }>
        | undefined
      const actions = (changes as unknown as { actions?: (EditAction | null)[] | null }[]).flatMap(
        ({ actions }) => actions ?? []
      )
      const shared = actions.flatMap((action) => {
        const { reference_id, quantity } = action?.details ?? {}
        const line = order?.items?.find((item) => item?.id === reference_id)
        if (action?.action !== ChangeActionType.ITEM_UPDATE || !line || quantity == null) return []
        const adjustments = discountsOfPieces(line, quantity, order?.promotions ?? [])
        return adjustments.length > 0
          ? [{ id: action.id, details: { ...action.details, adjustments } }]
          : []
      })
      if (shared.length > 0) await orders.updateOrderChangeActions(shared)
      return orders.previewOrderChange(orderId)
    },
    ORDER_LOCK
  )
}
