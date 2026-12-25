import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { HttpTypes } from "@medusajs/framework/types"
import type { PaymentAttemptDTO } from "@artisankatha/shared"
import { refetchCart } from "@medusajs/medusa/api/store/carts/helpers"

import { findPaidBag } from "../../../../../lib/paid-bag"
import { attemptAnswer } from "../../../../../modules/checkout/attempt"
import { openBag } from "../../../../../workflows/checkout/open-bag"

/** The bag, and beside it the attempt whose payment is there while no order is made of it yet. */
type OpenedBag = HttpTypes.StoreCartResponse & Readonly<{ paid_attempt?: PaymentAttemptDTO }>

// POST /store/carts/:id/today: what the storefront asks as /bag or /checkout opens (ADR 0194). It brings
// a bag that nobody pays for to today's prices and promotions, and answers it as Medusa's own read does,
// with the same fields. The checkout asks for the bag's payment as well, and a bag that is paid for
// already answers its attempt too (ADR 0196). The rule of every cart's route has checked whose bag it is
// (ADR 0098).
export async function POST(
  req: MedusaStoreRequest<unknown, HttpTypes.SelectParams & { payment?: "true" }>,
  res: MedusaResponse<OpenedBag>
) {
  const id = req.params.id!
  const look = req.validatedQuery.payment ? findPaidBag(req.scope, id) : null
  const [paid] = await Promise.all([look, openBag(req.scope, id)])
  const cart = await refetchCart(id, req.scope, req.queryConfig.fields)
  res.json({ cart, ...(paid && { paid_attempt: attemptAnswer(paid, { paid: true }) }) })
}
