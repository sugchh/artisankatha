import { displayIdOf } from "@artisankatha/shared"
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { scriptArguments } from "../config/env"
import {
  correctEveryTaxDocument,
  correctionLine,
  type CorrectionDone,
} from "../lib/tax-corrections"

// The operator's way back after a `tax_correction_failed` that Sentry reported (ADR 0144), once its
// cause is fixed: Medusa's event bus has tried the subscriber for about 2 hours and stopped (ADR
// 0164), so this runs the corrections rule again for the order its number names, for every event the
// order can have had (its cancellation, its refunds and each received return), under the order's
// lock. What an earlier run did stays done, so it issues only what is missing, and says so. A
// correction that fails again ends the command in failure with its own line, and is reported at once.
// Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/tax-corrections.ts -- --order 1042

const USAGE =
  "tax-corrections takes one order's number, such as 1042 or AK-1042: npx medusa exec ./src/scripts/tax-corrections.ts -- --order <order number>"

/** Medusa's number from the script's arguments, or a refusal that says how to run it. */
export function orderNumberOf(given: readonly string[]): number {
  const [flag, value, ...rest] = given
  const displayId = displayIdOf(value ?? "")
  if (flag !== "--order" || displayId === null || rest.length > 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, USAGE)
  }
  return displayId
}

export default async function taxCorrections({ container, args }: ExecArgs): Promise<void> {
  const displayId = orderNumberOf([...args, ...scriptArguments(process.argv)])
  const done = await runTaxCorrections(container, displayId)
  container.resolve(ContainerRegistrationKeys.LOGGER).info(correctedLine(displayId, done))
}

/** The line the script prints: what it changed, or that nothing was missing. */
export function correctedLine(displayId: number, done: readonly CorrectionDone[]): string {
  const said = done.map(correctionLine)
  return `tax-corrections #${displayId}: ${said.length > 0 ? said.join("; ") : "nothing was missing"}`
}

/** The corrections behind the arguments, so a test runs them with the container. */
export async function runTaxCorrections(
  container: MedusaContainer,
  displayId: number
): Promise<CorrectionDone[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id"],
    // Query types an order's number as text.
    filters: { display_id: String(displayId), is_draft_order: false },
  })
  const order = data[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `No order #${displayId}`)
  return correctEveryTaxDocument(container, order.id)
}
