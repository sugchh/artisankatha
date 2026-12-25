import { RAZORPAY } from "@artisankatha/shared"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { config } from "../config/env"
import { CHECKOUT_EVENTS } from "../modules/checkout/attempt"
import { WebhookDelivery } from "../modules/razorpay/client"
import { PAID_EVENTS } from "../modules/razorpay/service"
import { signedBody } from "../modules/razorpay/signature"

/**
 * Lets a delivery through to Medusa's route only when Razorpay signed it with the webhook's secret,
 * over the bytes as they came (ADR 0103). Medusa's route for /hooks/payment/:provider puts every
 * body it gets into its event queue and answers 200, and the provider reads it a few seconds later,
 * so without this anyone could fill the queue with jobs that fail. The store takes Razorpay's deliveries alone:
 * any other provider's path answers 404, and every delivery is refused while the store has no
 * Razorpay account. The provider checks the signature again before it reads the delivery.
 */
export function refuseUnsignedDelivery(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  // Medusa takes the provider's id with or without its "pp_".
  const { provider } = req.params
  if ((provider.startsWith("pp_") ? provider : `pp_${provider}`) !== RAZORPAY) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "The store takes no deliveries here.")
  }
  const secret = config.phase === "run" ? config.razorpay?.webhookSecret : undefined
  if (!signedBody(req.rawBody, req.headers, secret)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Razorpay didn't sign this delivery.")
  }
  next()
}

/**
 * How long the store's own answer to a delivery waits, so that the shopper's browser usually comes
 * first. Medusa's answer waits 5 seconds.
 */
const OWN_ANSWER_DELAY_MS = 2_000

/**
 * Has the store itself look at a Razorpay order that Razorpay says was paid (ADR 0190), beside what
 * Medusa does with the delivery: Medusa makes the order and says nothing when it can't, and a payment
 * that comes to an attempt that has ended reaches nobody. Runs once the delivery's signature was
 * checked. The event carries the Razorpay order's id alone, nothing about the payer.
 *
 * A payment that Razorpay only authorized is the store's alone: Medusa would make the order with it
 * as it stands, and nothing would take the money. Settle captures it first.
 */
export async function hearPaidOrders(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  const delivery = WebhookDelivery.safeParse(req.body)
  if (!delivery.success || !PAID_EVENTS.has(delivery.data.event)) return next()
  const { order, payment } = delivery.data.payload
  const razorpay_order_id = order?.entity.id ?? payment?.entity.order_id
  if (!razorpay_order_id) return next()
  await req.scope
    .resolve(Modules.EVENT_BUS)
    .emit(
      { name: CHECKOUT_EVENTS.razorpay_paid, data: { razorpay_order_id } },
      { delay: OWN_ANSWER_DELAY_MS }
    )
  if (delivery.data.event === "payment.authorized") return void res.sendStatus(200)
  next()
}
