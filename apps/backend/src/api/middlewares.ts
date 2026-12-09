import { defineMiddlewares } from "@medusajs/framework/http"

import { handleError } from "../lib/errors"
import { refuseNul } from "../lib/nul"
import { authMiddlewares } from "./auth/middlewares"
import { storeMiddlewares } from "./store/middlewares"

// Medusa reads the backend's middlewares from this file: a NUL refused on every route a shopper's
// request reaches (ADR 0099), each domain's routes, and an error handler that answers a refusal
// with a shared code in the shared words (ADR 0075).
export default defineMiddlewares({
  routes: [
    { matcher: "/store", middlewares: [refuseNul] },
    { matcher: "/auth", middlewares: [refuseNul] },
    ...authMiddlewares,
    ...storeMiddlewares,
  ],
  errorHandler: handleError,
})
