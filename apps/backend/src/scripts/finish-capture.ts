import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

import { scriptArguments } from "../config/env"
import type { CashOrder, CashPayment } from "../lib/cash-owed"
import { underCaptureLock } from "../lib/cod-capture"
import { paymentRows } from "../lib/order-view"

// The operator's way to finish a payment that stopped half recorded (ADR 0168). Medusa writes that a
// payment was captured, and then the order's own transaction. A backend that died in between leaves
// an order whose payment reads Captured beside an outstanding amount, and Admin has no button for it.
// The follow-up job finishes a delivered order's cash until 3 days after the delivery. This is for
// after that, and for an order paid online, which no run looks for.
//
// It runs Medusa's own capture workflow, under the lock the cash is recorded under. On a payment that
// reads captured the workflow captures nothing and asks Razorpay for nothing (Medusa 2.23.1): it adds
// the order's transaction alone. An order with no such payment, or whose payment is recorded already,
// is refused, so this never records money that nobody took. Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/finish-capture.ts order_01K…

const USAGE =
  "finish-capture takes one order's id, such as order_01K…: npx medusa exec ./src/scripts/finish-capture.ts <order id>"

/** The order's id from the script's arguments, or a refusal that says how to run it. */
export function orderIdOf(given: readonly string[]): string {
  const [orderId, ...rest] = given
  if (!orderId || rest.length > 0 || !/^order_[0-9A-Z]+$/.test(orderId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, USAGE)
  }
  return orderId
}

export default async function finishCapture({ container, args }: ExecArgs): Promise<void> {
  const orderId = orderIdOf([...args, ...scriptArguments(process.argv)])
  const payments = await runFinishCapture(container, orderId)
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info(`finish-capture ${orderId}: recorded as paid by ${payments.join(", ")}`)
}

/** Records the order's captured payments on it, and answers their ids. A test runs it with the container. */
export async function runFinishCapture(
  container: MedusaContainer,
  orderId: string
): Promise<string[]> {
  return underCaptureLock(container, orderId, undefined, async () => {
    const payments = await capturedNotRecorded(container, orderId)
    for (const payment_id of payments) {
      await capturePaymentWorkflow(container).run({ input: { payment_id } })
    }
    return payments
  })
}

/** The payments of an order that read captured, while the order records none. Refuses any other order. */
async function capturedNotRecorded(container: MedusaContainer, orderId: string): Promise<string[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      "id",
      "payment_collections.payments.id",
      "payment_collections.payments.captured_at",
      "transactions.reference",
    ],
    filters: { id: orderId, is_draft_order: false },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as CashOrder<CashPayment> | undefined
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `No order ${orderId}`)
  const captured = paymentRows(order).flatMap(({ id, captured_at }) => (captured_at ? [id] : []))
  if (captured.length === 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order ${orderId} has no payment that reads Captured, so there is nothing to finish`
    )
  }
  if (order.transactions?.some((one) => one?.reference === "capture")) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order ${orderId} records its payment already`
    )
  }
  return captured
}
