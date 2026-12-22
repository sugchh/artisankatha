import { displayIdOf, formatFullDate, istDate } from "@artisankatha/shared"
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { scriptArguments } from "../config/env"
import { issueInvoiceWorkflow } from "../workflows/invoicing/issue-invoice"

// Issues an order's GST invoice without booking a parcel (ADR 0140), for an order that leaves the
// store outside Create shipment, which issues the invoice itself before it books (ADR 0141). It
// runs the issue workflow, whose step decides what is issued and what is refused, for the order its
// number names, as Admin has it without the #, or as the shopper's pages and emails print it, AK-1042.
// A refusal ends the command in failure with the step's words. Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/issue-invoice.ts 1042

const USAGE =
  "issue-invoice takes one order's number, such as 1042 or AK-1042: npx medusa exec ./src/scripts/issue-invoice.ts <order number>"

/** Medusa's number from the script's arguments: one order's number, or a refusal that says how to run it. */
export function orderNumberOf(given: readonly string[]): number {
  const [only, ...rest] = given
  const displayId = displayIdOf(only ?? "")
  if (displayId === null || rest.length > 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, USAGE)
  }
  return displayId
}

export default async function issueInvoice({ container, args }: ExecArgs): Promise<void> {
  const displayId = orderNumberOf([...args, ...scriptArguments(process.argv)])
  const invoice = await runIssueInvoice(container, displayId)
  container.resolve(ContainerRegistrationKeys.LOGGER).info(issuedLine(displayId, invoice))
}

/**
 * The line the script prints for an issued invoice. The workflow engine hands its result back
 * through JSON, so the time it was issued comes as text, whatever the step's type says.
 */
export function issuedLine(
  displayId: number,
  invoice: Readonly<{ number: string; issued_at: Date | string }>
): string {
  const day = formatFullDate(istDate(new Date(invoice.issued_at)))
  return `issue-invoice #${displayId}: ${invoice.number}, issued on ${day}`
}

/** The issue behind the arguments, so a test runs it with the container. */
export async function runIssueInvoice(container: MedusaContainer, displayId: number) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id"],
    // Query types an order's number as text.
    filters: { display_id: String(displayId), is_draft_order: false },
  })
  const order = data[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `No order #${displayId}`)
  const { result } = await issueInvoiceWorkflow(container).run({ input: { order_id: order.id } })
  return result
}
