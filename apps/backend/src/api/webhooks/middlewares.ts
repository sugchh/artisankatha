import { CourierEventBody } from "@artisankatha/shared"
import { validateAndTransformBody, type MiddlewareRoute } from "@medusajs/framework/http"

import { requireCourierToken } from "../../lib/courier-webhook"

// Shiprocket's tracking webhook (ADR 0143): the token, then the body through the shared contract.
export const webhookMiddlewares: MiddlewareRoute[] = [
  {
    matcher: "/webhooks/courier-events",
    method: ["POST"],
    middlewares: [requireCourierToken, validateAndTransformBody(CourierEventBody)],
  },
]
