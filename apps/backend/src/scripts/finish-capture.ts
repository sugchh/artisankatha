import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { scriptArguments } from "../config/env"
import { runFinishCapture } from "../lib/finish-capture"

// The operator's way to finish a payment that stopped half recorded (ADR 0168). Medusa writes that a
// payment was captured, and then the order's own transaction. A backend that died in between leaves
// an order whose payment reads Captured beside an outstanding amount, and Admin has no button for it.
// The follow-up job finishes a delivered order's cash, and a payment online, until their 3 days are
// over. This is for after that.
//
// It adds the order's transaction alone (lib/finish-capture.ts). An order with no payment that reads
// captured, or whose payment is recorded already, is refused, so this never records money that nobody
// took. Run it from apps/backend:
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
