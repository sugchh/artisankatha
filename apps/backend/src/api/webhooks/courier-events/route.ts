import { CourierEventOrder, type CourierEventBodyOutput } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { takeScan } from "../../../lib/courier-scans"
import { reportFailure } from "../../../lib/report"

// POST /webhooks/courier-events (ADR 0143): Shiprocket's tracking webhook, on a path that names
// neither Shiprocket nor its abbreviations, which its panel refuses. The middleware has checked the
// token and read the body. The route takes the scan itself, with no event or subscriber between them,
// and answers 200 whatever happened, as Shiprocket asks of a webhook's address. An event that names no
// AWB or no status never reaches the workflow. A failure is reported to the operator with the AWB and
// the courier's status, and the scan waits for the follow-up job (lib/courier-scans.ts, ADR 0192). A
// later scan from Shiprocket, or Admin's own Mark as delivered, covers it too.
export async function POST(req: MedusaRequest<CourierEventBodyOutput>, res: MedusaResponse) {
  const { awb, label, timestamp } = req.validatedBody
  const failed = (cause: unknown) =>
    reportFailure(
      req.scope.resolve(ContainerRegistrationKeys.LOGGER),
      "courier_event_failed",
      { awb, courier_status: label },
      cause
    )
  if (!awb || !label) failed(`The courier event names no ${awb ? "status" : "AWB"}`)
  else {
    const order = CourierEventOrder.parse(req.body)
    await takeScan(req.scope, { awb, label, timestamp, order }).catch(failed)
  }
  res.sendStatus(200)
}
