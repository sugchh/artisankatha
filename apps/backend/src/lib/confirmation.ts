import { readOrderMeta, type OrderViewDTO } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { now } from "./clock"
import { emailKey } from "./email-keys"
import { LOOK_BACK_MS } from "./follow-ups"
import { readEmailRows } from "./send-email"

/** How long an order's confirmation takes at most when all is well: it goes seconds after the order. */
const ON_ITS_WAY_MS = 2 * 60_000

/**
 * What an order's page says of its confirmation when that hasn't gone (ADR 0172), in the owner's words:
 * that the details come `soon`, for as long as the follow-up job sends the email that a crash or Amazon
 * cost it, or nothing of an email when `none` comes. An order whose confirmation went, or that is so new
 * that it is on its way, answers nothing, and its page says that the details were emailed.
 *
 * The job sends the confirmation of an order that a payment attempt made, for 3 days, unless its
 * notifications are off (follow-ups.ts). A cancelled order's page speaks of no confirmation.
 */
export async function confirmationOf(
  container: MedusaContainer,
  orderId: string,
  { placed_at, stage }: Pick<OrderViewDTO, "placed_at" | "stage">
): Promise<Pick<OrderViewDTO, "confirmation">> {
  const age = now().getTime() - new Date(placed_at).getTime()
  if (stage === "cancelled" || age < ON_ITS_WAY_MS) return {}
  const [email] = await readEmailRows(container, [emailKey("order-confirmed", orderId)])
  if (email?.status === "success") return {}
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["metadata", "no_notification"],
    filters: { id: orderId },
  })
  const order = data[0]
  const comes = !order?.no_notification && Boolean(readOrderMeta(order?.metadata)?.attempt_id)
  return { confirmation: comes && age <= LOOK_BACK_MS ? "soon" : "none" }
}
