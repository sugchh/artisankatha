import { defineMiddlewares } from "@medusajs/framework/http"

import { handleError } from "../lib/errors"
import { authMiddlewares } from "./auth/middlewares"
import { storeMiddlewares } from "./store/middlewares"

// Medusa reads the backend's middlewares from this file: each domain's routes, and an error
// handler that answers a refusal with a shared code in the shared words (ADR 0075).
export default defineMiddlewares({
  routes: [...authMiddlewares, ...storeMiddlewares],
  errorHandler: handleError,
})
