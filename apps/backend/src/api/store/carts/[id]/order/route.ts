import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { BagOrderDTO } from "@artisankatha/shared"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { readBagPayment } from "../../../../../lib/paid-bag"
import { attemptAnswer } from "../../../../../modules/checkout/attempt"
import { readCartOrder } from "../../../../../modules/checkout/cart"

// GET /store/carts/:id/order (ADR 0203): what became of a bag, for a page that was drawn from it and is
// still open: another tab may have ordered it, and its browser may hold a newer bag. It answers the order,
// or the attempt whose payment is there while no order is made of it yet (ADR 0196). A read: it starts,
// settles and tells nothing. The rule of every cart's route has checked whose bag it is (ADR 0098). The
// payment is read first, so an order that is made meanwhile is named.
export async function GET(req: MedusaStoreRequest, res: MedusaResponse<BagOrderDTO>) {
  const id = req.params.id!
  const payment = await readBagPayment(req.scope, id)
  const order = await readCartOrder(req.scope.resolve(ContainerRegistrationKeys.QUERY), id)
  const paid = !order && payment?.paid === true ? payment.attempt : null
  res.json({
    order: order && { id: order.order_id },
    ...(paid && { paid_attempt: attemptAnswer(paid, { paid: true }) }),
  })
}
