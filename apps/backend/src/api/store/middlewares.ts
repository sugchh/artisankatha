import type { MiddlewareRoute } from "@medusajs/framework/http"

import { refuseOddAccountAddresses, refuseOddCartAddresses } from "../../lib/addresses"
import { refuseOthersCarts } from "../../lib/carts"

// The store's rules on Medusa's own Store API routes. A matcher without a method covers every route
// under it, so the cart's own rule reaches its read, its update, its lines, its delivery, its
// transfer and its order. With a method, Medusa matches that path alone: a payment collection names
// its cart in the body (ADR 0098), and each write that holds an address is read by the checkout's
// rule after the cart's owner is checked (ADR 0099).
export const storeMiddlewares: MiddlewareRoute[] = [
  { matcher: "/store/carts/:id", middlewares: [refuseOthersCarts] },
  { matcher: "/store/payment-collections", method: ["POST"], middlewares: [refuseOthersCarts] },
  { matcher: "/store/carts", method: ["POST"], middlewares: [refuseOddCartAddresses] },
  { matcher: "/store/carts/:id", method: ["POST"], middlewares: [refuseOddCartAddresses] },
  {
    matcher: "/store/customers/me/addresses",
    method: ["POST"],
    middlewares: [refuseOddAccountAddresses],
  },
  {
    matcher: "/store/customers/me/addresses/:address_id",
    method: ["POST"],
    middlewares: [refuseOddAccountAddresses],
  },
]
