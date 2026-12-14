import { ProductDetailsBody } from "@artisankatha/shared"
import { validateAndTransformBody, type MiddlewareRoute } from "@medusajs/framework/http"

import { validateUploadedImages } from "../../lib/media-validation"
import { refuseNul } from "../../lib/nul"

// The store's rules on its own Admin routes. Medusa asks for a signed-in Admin user on every route
// under /admin before these run. The facts route refuses a NUL, which Postgres can't keep, in its
// address and in a save's body. A save's body is then checked against the shared schema, and a body
// outside it answers 400 (ADR 0111). Medusa's own upload route, after Medusa has read its files,
// checks each photograph and keeps only a copy with nothing hidden in it (ADR 0115).
export const adminMiddlewares: MiddlewareRoute[] = [
  { matcher: "/admin/products/:id/details", middlewares: [refuseNul] },
  {
    matcher: "/admin/products/:id/details",
    method: ["POST"],
    middlewares: [validateAndTransformBody(ProductDetailsBody)],
  },
  { matcher: "/admin/uploads", method: ["POST"], middlewares: [validateUploadedImages] },
]
