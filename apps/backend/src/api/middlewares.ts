import { defineMiddlewares } from "@medusajs/framework/http"

import { handleError } from "../lib/errors"
import { refuseNul } from "../lib/nul"
import { hearPaidOrders, refuseUnsignedDelivery } from "../lib/razorpay-webhook"
import { adminMiddlewares } from "./admin/middlewares"
import { authMiddlewares } from "./auth/middlewares"
import { storeMiddlewares } from "./store/middlewares"
import { webhookMiddlewares } from "./webhooks/middlewares"

// Medusa reads the backend's middlewares from this file: a NUL refused on every route a shopper's
// request reaches (ADR 0099), a webhook delivery refused unless Razorpay signed it (ADR 0103) and
// a paid one heard by the store itself (ADR 0190),
// each domain's routes, the store's own Admin routes and the courier's webhook among them
// (ADR 0143), and an error handler that answers a refusal with a shared code in the shared words
// (ADR 0075).
export default defineMiddlewares({
  routes: [
    { matcher: "/store", middlewares: [refuseNul] },
    { matcher: "/auth", middlewares: [refuseNul] },
    {
      matcher: "/hooks/payment/:provider",
      method: ["POST"],
      bodyParser: { preserveRawBody: true },
      middlewares: [refuseUnsignedDelivery, hearPaidOrders],
    },
    ...adminMiddlewares,
    ...authMiddlewares,
    ...storeMiddlewares,
    ...webhookMiddlewares,
  ],
  errorHandler: handleError,
})
