import {
  ChangeActionType,
  ContainerRegistrationKeys,
  MathBN,
  Modules,
  OrderChangeType,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { assertHeld } from "../../../lib/lease"

/** In rupees. Less than this is no money. */
const HALF_A_PAISA = 0.005

export type CreditRefundInput = Readonly<{
  order_id: string
  amount: number
  /** The refund it is for, when that one's transaction may not be written yet. */
  refund_id?: string
  /** The order is cancelled: once everything has gone back, it comes to nothing. */
  closes?: boolean
}>

// What Medusa's own refund does to an order's total (ADR 0170): a refund that wasn't owed lowers the
// total by its amount, so that the order asks for nothing in its place. Medusa's step refuses a
// cancelled order, once the money has gone, so the order module is asked itself.
//
// It counts what the order has outstanding once the refund is on it, from the total and the
// transactions themselves. A refund that was owed, or whose credit is written, leaves nothing to
// credit, so a second run writes nothing, whichever of the two the first had got to. The order's
// summary doesn't say it: Medusa keeps one for each version of an order, and one that was undone
// halfway is out by the refund.
//
// A cancelled order that gave everything back can come to less than nothing: Medusa credits all that went
// back, also of an order that was edited down before, and two runs can have credited the same refund. Admin
// then offers to give back more. The line that closes such an order is a negative one.
export const creditRefundStep = createStep(
  "credit-refund",
  async ({ order_id, amount, refund_id, closes }: CreditRefundInput, { container }) => {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: [
        "id",
        "total",
        "transactions.amount",
        "transactions.reference",
        "transactions.reference_id",
        "items.return_requested_total",
        "payment_collections.id",
      ],
      filters: { id: order_id },
    })
    // Typed by hand: the check runs without Medusa's generated types too.
    const order = data[0] as unknown as {
      total: number
      items?: { return_requested_total?: number }[]
      transactions?: { amount: number; reference?: string; reference_id?: string }[]
      payment_collections?: { id: string }[]
    }
    const others = (order.transactions ?? []).filter(
      ({ reference, reference_id }) =>
        !refund_id || reference !== "refund" || reference_id !== refund_id
    )
    const held = MathBN.sum(0, ...others.map((one) => one.amount), refund_id ? -amount : 0)
    // A piece that is asked back is owed already, as Medusa counts it: its price comes off the total
    // once it is here.
    const askedBack = (order.items ?? []).map((item) => item.return_requested_total ?? 0)
    // The total is worked out through its GST, so it can be a hair off what the pieces cost.
    const isNothing = (sum: Parameters<typeof MathBN.abs>[0]) =>
      MathBN.lt(MathBN.abs(sum), HALF_A_PAISA)
    const isOver = Boolean(closes) && isNothing(held)
    const outstanding = isOver ? order.total : MathBN.sub(order.total, held, ...askedBack)
    if (isNothing(outstanding) || (MathBN.lt(outstanding, 0) && !isOver)) {
      return new StepResponse<string | null, string>(null)
    }
    const all = MathBN.gt(outstanding, MathBN.sub(amount, HALF_A_PAISA))
    const credit = all ? MathBN.convert(amount) : outstanding

    assertHeld()
    const orders = container.resolve(Modules.ORDER)
    const change = await orders.createOrderChange({
      order_id,
      change_type: OrderChangeType.CREDIT_LINE,
    })
    try {
      await orders.addOrderAction({
        order_change_id: change.id,
        order_id,
        action: ChangeActionType.CREDIT_LINE_ADD,
        reference: "payment_collection",
        reference_id: order.payment_collections?.[0]?.id,
        amount: credit,
      })
      await orders.confirmOrderChange(change.id)
    } catch (error) {
      await orders.deleteOrderChanges(change.id)
      throw error
    }
    return new StepResponse<string | null, string>(change.id)
  }
)
