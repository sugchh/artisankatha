import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { scriptArguments } from "../config/env"
import { runUndoCapture } from "../lib/undo-capture"

// The operator's way to take back what an order records as paid and nobody paid (ADR 0171): a payment
// written down twice, or the cash of a parcel that came back undelivered after a scan said delivered, or
// that only Admin's Mark as delivered said had arrived. It moves no money and tells the shopper nothing
// (lib/undo-capture.ts). An order whose parcel the courier delivered, or whose cash was refunded since,
// is refused. Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/undo-capture.ts order_01K…

const USAGE =
  "undo-capture takes one order's id, such as order_01K…: npx medusa exec ./src/scripts/undo-capture.ts <order id>"

/** The order's id from the script's arguments, or a refusal that says how to run it. */
export function orderIdOf(given: readonly string[]): string {
  const [orderId, ...rest] = given
  if (!orderId || rest.length > 0 || !/^order_[0-9A-Z]+$/.test(orderId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, USAGE)
  }
  return orderId
}

export default async function undoCapture({ container, args }: ExecArgs): Promise<void> {
  const orderId = orderIdOf([...args, ...scriptArguments(process.argv)])
  const done = await runUndoCapture(container, orderId)
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`undo-capture ${orderId}: ${done}`)
}
