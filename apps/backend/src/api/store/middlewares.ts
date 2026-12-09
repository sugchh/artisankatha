import type { MiddlewareRoute } from "@medusajs/framework/http"

import { refuseOthersCarts } from "../../lib/carts"

// The store's rules on Medusa's own Store API routes. A matcher without a method covers every route
// under it, so the cart's own rule reaches its read, its update, its lines, its delivery, its
// transfer and its order. A payment collection names its cart in the body, and with a method
// Medusa matches that path alone (ADR 0098).
export const storeMiddlewares: MiddlewareRoute[] = [
  { matcher: "/store/carts/:id", middlewares: [refuseOthersCarts] },
  { matcher: "/store/payment-collections", method: ["POST"], middlewares: [refuseOthersCarts] },
]
