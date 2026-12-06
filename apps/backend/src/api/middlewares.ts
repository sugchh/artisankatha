import { defineMiddlewares } from "@medusajs/framework/http"

import { handleError } from "../lib/errors"

// Medusa reads the backend's middlewares from this file. Its error handler answers a refusal with
// a shared code in the shared words (ADR 0075). The routes' own middlewares join it later.
export default defineMiddlewares({
  errorHandler: handleError,
})
