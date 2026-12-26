import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { BagOrderDTO } from "@artisankatha/shared"

import { readBagPayment, readMadeOrder } from "../../../../../lib/paid-bag"
import { attemptAnswer } from "../../../../../modules/checkout/attempt"

// GET /store/carts/:id/order (ADR 0203): what became of a bag, for a page that was drawn from it and is
// still open: another tab may have ordered it, and its browser may hold a newer bag. It answers the order,
// or the attempt whose payment is there while no order is made of it yet (ADR 0196). It starts, settles and
// tells nothing. The rule of every cart's route has checked whose bag it is (ADR 0098). An order counts
// once it is made: while one is being made, the read waits two seconds for the bag, as Medusa's own cart
// writes do, and then answers 409. The order is looked for again after the payment, since one can be made
// while Razorpay is asked.
export async function GET(req: MedusaStoreRequest, res: MedusaResponse<BagOrderDTO>) {
  const id = req.params.id!
  let order = await readMadeOrder(req.scope, id)
  const payment = order ? null : await readBagPayment(req.scope, id)
  const paid = payment?.paid === true ? payment.attempt : null
  if (!order && !paid) order = await readMadeOrder(req.scope, id)
  res.json({
    order: order && { id: order.order_id },
    ...(paid && { paid_attempt: attemptAnswer(paid, { paid: true }) }),
  })
}
