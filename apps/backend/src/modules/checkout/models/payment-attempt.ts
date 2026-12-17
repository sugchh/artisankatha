import {
  ATTEMPT_END_REASONS,
  PAYMENT_ATTEMPT_STATUSES,
  PAYMENT_PROVIDERS,
} from "@artisankatha/shared"
import { model } from "@medusajs/framework/utils"

// One press of Pay, or one cash order, for exact bag contents, amount, delivery address and way to
// pay (ADR 0137). The hold is the row itself: `hold_lines` names the stock the attempt holds while
// it is `active` or `settling` and `expires_at` is ahead, and every check of stock subtracts the
// live rows of other carts. Medusa reserves stock only when the order is made. Money is whole
// paise. The refund of a payment the store can't honour gets its columns with slice 62.
const PaymentAttempt = model
  .define(
    { name: "PaymentAttempt", tableName: "payment_attempt" },
    {
      id: model.id({ prefix: "pa" }).primaryKey(),
      cart_id: model.text(),
      provider: model.enum([...PAYMENT_PROVIDERS]),
      status: model.enum([...PAYMENT_ATTEMPT_STATUSES]).default("active"),
      end_reason: model.enum([...ATTEMPT_END_REASONS]).nullable(),
      /** sha256 of the sorted lines, the amount, the delivery PIN and state, and the way to pay. */
      content_hash: model.text(),
      amount_paise: model.number(),
      currency: model.text().default("inr"),
      expires_at: model.dateTime(),
      /** `[{ inventory_item_id, quantity }]`: the stock this attempt holds. */
      hold_lines: model.json(),
      razorpay_order_id: model.text().nullable(),
      razorpay_payment_id: model.text().nullable(),
      payment_session_id: model.text().nullable(),
      order_id: model.text().nullable(),
      /** The payment came after the deadline and took its pieces again. */
      late: model.boolean().default(false),
      last_error: model.text().nullable(),
      settled_at: model.dateTime().nullable(),
    }
  )
  .indexes([
    { on: ["status", "expires_at"], where: "deleted_at IS NULL" },
    { on: ["cart_id"], where: "deleted_at IS NULL" },
    { on: ["razorpay_order_id"], unique: true, where: "deleted_at IS NULL" },
  ])

export default PaymentAttempt
