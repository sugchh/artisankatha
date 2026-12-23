import type { CourierEventBodyOutput } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { reportFailure } from "../../../lib/report"
import { applyTrackingEventWorkflow } from "../../../workflows/logistics/apply-tracking-event"

// POST /webhooks/courier-events (ADR 0143): Shiprocket's tracking webhook, on a path that names
// neither Shiprocket nor its abbreviations, which its panel refuses. The middleware has checked the
// token and read the body. The route runs the one workflow itself, with no event or subscriber
// between them, and answers 200 whatever happened, as Shiprocket asks of a webhook's address. An
// event that names no AWB or no status never reaches the workflow. A failure is reported to the
// operator with the AWB and the courier's status, and a later scan from Shiprocket, or Admin's own
// Mark as delivered, covers it. So is a parcel that came back to the warehouse after a scan had said
// delivered, once: the store then recorded cash that nobody paid, and only the operator can tell which
// scan was wrong (ADR 0171).
export async function POST(req: MedusaRequest<CourierEventBodyOutput>, res: MedusaResponse) {
  const { awb, label, timestamp } = req.validatedBody
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const failed = (cause: unknown) =>
    reportFailure(logger, "courier_event_failed", { awb, courier_status: label }, cause)
  if (!awb || !label) {
    failed(`The courier event names no ${awb ? "status" : "AWB"}`)
  } else {
    try {
      const input = { awb, label, timestamp }
      const { result } = await applyTrackingEventWorkflow(req.scope).run({ input })
      logger.info(`courier event ${result.outcome} awb=${awb}`)
      if (result.undelivered) {
        const why =
          "The courier brought the parcel back to the warehouse after it had said delivered"
        reportFailure(logger, "delivered_then_returned", { order_id: result.order_id, awb }, why)
      }
    } catch (error) {
      failed(error)
    }
  }
  res.sendStatus(200)
}
