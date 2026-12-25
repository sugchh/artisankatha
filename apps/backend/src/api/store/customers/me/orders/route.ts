import {
  ACCOUNT_ORDERS_PAGE_SIZE,
  type AccountOrdersDTO,
  type AccountOrdersQueryInput,
} from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readOrderViews } from "../../../../../lib/order-view"

// GET /store/customers/me/orders?page=: a page of Your orders (ADR 0136), ten of the signed-in
// customer's orders, the newest first, each as its order's page shows it, and whether a later page
// holds older ones. Medusa's own authenticate("customer") stands in front of every route under
// /store/customers/me, so the customer is always the token's, and the middleware has checked the
// page against the shared query. A page past the last holds no orders. One that can't be shown is
// named beside the others (ADR 0194).
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, AccountOrdersQueryInput>,
  res: MedusaResponse<AccountOrdersDTO>
) {
  const skip = (req.validatedQuery.page - 1) * ACCOUNT_ORDERS_PAGE_SIZE
  const { orders, unread, count } = await readOrderViews(
    req.scope,
    { customer_id: req.auth_context.actor_id },
    { skip, take: ACCOUNT_ORDERS_PAGE_SIZE }
  )
  res.json({
    orders,
    has_older: skip + orders.length + unread.length < count,
    ...(unread.length > 0 && { unread }),
  })
}
