import { defineMiddlewares } from "@medusajs/framework/http"

import { handleError } from "../lib/errors"
import { refuseNul } from "../lib/nul"
import { refuseUnsignedDelivery } from "../lib/razorpay-webhook"
import { authMiddlewares } from "./auth/middlewares"
import { storeMiddlewares } from "./store/middlewares"

// Medusa reads the backend's middlewares from this file: a NUL refused on every route a shopper's
// request reaches (ADR 0099), a webhook delivery refused unless Razorpay signed it (ADR 0103),
// each domain's routes, and an error handler that answers a refusal with a shared code in the
// shared words (ADR 0075).
export default defineMiddlewares({
  routes: [
    { matcher: "/store", middlewares: [refuseNul] },
    { matcher: "/auth", middlewares: [refuseNul] },
    {
      matcher: "/hooks/payment/:provider",
      method: ["POST"],
      bodyParser: { preserveRawBody: true },
      middlewares: [refuseUnsignedDelivery],
    },
    ...authMiddlewares,
    ...storeMiddlewares,
  ],
  errorHandler: handleError,
})
