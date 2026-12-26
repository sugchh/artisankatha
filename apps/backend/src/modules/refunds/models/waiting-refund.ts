import { model } from "@medusajs/framework/utils"

// An order's refund that was meant to go, didn't, and goes by the operator's press alone (ADR 0200): one
// pressed in Admin that never reached Razorpay, or one that Razorpay took and its bank then failed. Medusa
// hides the first kind and has the second as gone, so neither says that it still waits. A row waits until
// it ends, and is told of each day until it is dismissed. It stays after that, and says who dismissed it.
// The run that works on the order's refunds writes it, under their lock (lib/waiting-refunds.ts).
const WaitingRefund = model
  .define(
    { name: "WaitingRefund", tableName: "waiting_refund" },
    {
      id: model.id({ prefix: "wref" }).primaryKey(),
      order_id: model.text(),
      payment_id: model.text(),
      /** Medusa's id of the refund. The next press for one that never went has another. */
      refund_id: model.text(),
      /** The receipt that Razorpay has it under, or would have: the same however often it is asked for. */
      receipt: model.text(),
      /** Razorpay's id of the refund that failed, or none for one that never reached Razorpay. */
      failed_id: model.text().nullable(),
      /** What of it was still to go when it was last told of. */
      amount_paise: model.number(),
      /** When it was asked for. */
      asked_at: model.dateTime(),
      told_at: model.dateTime().nullable(),
      dismissed_at: model.dateTime().nullable(),
      /** The Admin user who dismissed it. */
      dismissed_by: model.text().nullable(),
      /** When the store found that it had gone, that its order was cancelled, or that it was asked for again. */
      ended_at: model.dateTime().nullable(),
    }
  )
  .indexes([{ on: ["order_id"], where: "ended_at IS NULL AND deleted_at IS NULL" }])

export default WaitingRefund
