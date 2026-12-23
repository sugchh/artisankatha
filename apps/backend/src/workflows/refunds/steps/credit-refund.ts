import {
  ChangeActionType,
  ContainerRegistrationKeys,
  MathBN,
  Modules,
  OrderChangeType,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

export type CreditRefundInput = Readonly<{ order_id: string; amount: number }>

// What Medusa's own refund does to an order's total, for a refund whose transaction is written
// (ADR 0170): a refund that wasn't owed lowers the total by its amount, so that the order asks for
// nothing in its place. Medusa's step refuses a cancelled order, once the money has gone, so the
// order module is asked itself. It counts from what the order has outstanding now: a refund that was
// owed, or whose credit is written, leaves nothing to credit, and a second run writes nothing.
export const creditRefundStep = createStep(
  "credit-refund",
  async ({ order_id, amount }: CreditRefundInput, { container }) => {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["id", "summary.*", "payment_collections.id"],
      filters: { id: order_id },
    })
    // Typed by hand: the check runs without Medusa's generated types too.
    const order = data[0] as unknown as {
      summary?: { pending_difference?: number }
      payment_collections?: { id: string }[]
    }
    const outstanding = MathBN.convert(order.summary?.pending_difference ?? 0)
    const credit = MathBN.min(outstanding, amount)
    if (MathBN.lte(credit, 0)) return new StepResponse<string | null, string>(null)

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
