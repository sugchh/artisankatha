import type { CourierEventBodyOutput } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { applyTrackingEventWorkflow } from "../../../workflows/logistics/apply-tracking-event"

// POST /webhooks/courier-events (ADR 0143): Shiprocket's tracking webhook, on a path that names
// neither Shiprocket nor its abbreviations, which its panel refuses. The middleware has checked the
// token and read the body. The route runs the one workflow itself, with no event or subscriber
// between them, and answers 200 whatever happened, as Shiprocket asks of a webhook's address. An
// event that names no AWB or no status never reaches the workflow. A failure is a log line for the
// operator until Sentry comes (lesson 136), and a later scan from Shiprocket, or Admin's own Mark
// as delivered, covers it.
export async function POST(req: MedusaRequest<CourierEventBodyOutput>, res: MedusaResponse) {
  const { awb, label, timestamp } = req.validatedBody
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const failed = (cause: string) =>
    logger.error(`courier_event_failed awb=${awb} label=${label} cause=${cause}`)
  if (!awb || !label) {
    failed(`The courier event names no ${awb ? "status" : "AWB"}`)
  } else {
    try {
      const input = { awb, label, timestamp }
      const { result } = await applyTrackingEventWorkflow(req.scope).run({ input })
      logger.info(`courier event ${result.outcome} awb=${awb}`)
    } catch (error) {
      failed(causeOf(error))
    }
  }
  res.sendStatus(200)
}

/** The error's own words. A workflow rejects with a plain object that carries them, not an Error. */
function causeOf(error: unknown): string {
  if (error instanceof Error) return error.message
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === "string" ? message : String(error)
}
