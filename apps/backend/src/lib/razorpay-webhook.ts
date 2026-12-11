import { RAZORPAY } from "@artisankatha/shared"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { config } from "../config/env"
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
