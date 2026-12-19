import type { OrderViewDTO } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { now } from "../../../../lib/clock"
import { verifyOrderToken } from "../../../../lib/order-link"
import { readLinkedOrderView } from "../../../../lib/order-view"

// GET /store/order-links/:token: the order an order email's link names, as its page shows it, to
// whoever holds the link, signed in or not (ADR 0145, lib/order-link.ts for the token). A forged or
// expired token, one re-aimed at another order and an order that is gone answer 404 alike. The
// answer is the buyer's alone, so no cache on the way keeps it.
export async function GET(req: MedusaRequest, res: MedusaResponse<OrderViewDTO>) {
  const token = verifyOrderToken(req.params.token, now())
  const view = token ? await readLinkedOrderView(req.scope, token.order_id) : null
  if (!view) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found")
  res.setHeader("Cache-Control", "private, no-store")
  res.json(view)
}
