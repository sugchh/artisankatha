import { PaymentEvents } from "@medusajs/framework/utils"
import { WorkflowResponse, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import { addOrderTransactionStep, emitEventStep } from "@medusajs/medusa/core-flows"

import { creditRefundStep } from "./steps/credit-refund"
import { recountOrderStep } from "./steps/recount-order"

/** A refund that went, and the order that doesn't say so yet. The amount is in rupees. */
export type RecordRefundInput = Readonly<{
  order_id: string
  payment_id: string
  refund_id: string
  amount: number
  currency_code: string
  /** The payment's captures, for an order that may not have them either: each is written once. */
  captures: readonly Readonly<{ id: string; amount: number }>[]
}>

// Writes a refund that went on its order (ADR 0191), as Medusa's own workflow does after the money
// has gone: what it takes off the order's total, the transaction, and the event that its credit note
// and its email follow. It moves no money and asks Razorpay for nothing. Each part finds what an
// earlier run did, so a second run writes nothing twice.
//
// It is for the refunds that Medusa's workflow leaves off an order: one whose answer was lost, one
// whose backend died or whose database failed just after it went, and every one of a cancelled
// order, which Medusa refuses once the money is gone. Medusa's next refund would write such a one
// down with its own amount.
export const recordRefundWorkflow = createWorkflow(
  "record-refund",
  function (input: RecordRefundInput) {
    addOrderTransactionStep(
      transform({ input }, ({ input: { order_id, currency_code, captures } }) =>
        captures.map(({ id, amount }) => ({
          ...{ order_id, currency_code, amount },
          ...{ reference: "capture", reference_id: id },
        }))
      )
    ).config({ name: "add-captures" })
    // The transaction is last. The order counts as missing the refund until it is written, so a run
    // that stops before it is finished by the next.
    creditRefundStep(input)
    addOrderTransactionStep(
      transform({ input }, ({ input: { order_id, currency_code, ...input } }) => [
        {
          ...{ order_id, currency_code, amount: -input.amount },
          ...{ reference: "refund", reference_id: input.refund_id },
        },
      ])
    )
    recountOrderStep(input)
    emitEventStep({
      eventName: PaymentEvents.REFUNDED,
      data: transform({ input }, ({ input }) => ({ id: input.payment_id })),
    })
    return new WorkflowResponse(input.refund_id)
  }
)
