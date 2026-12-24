import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

// Every write under /store that stands open (ADR 0195). Medusa brings routes of its own that this
// store has no use for, and an upgrade can bring more. A route that isn't here answers as a path that
// the store doesn't have, so a new one of Medusa's is shut until somebody opens it, and so is a new one
// of the store's own. Reads aren't counted: each keeps to its own rule (api/store/middlewares.ts).
//
// The first list is what the storefront calls. The second is Medusa's own way to pay, which the
// storefront left for the store's payment attempts (ADR 0137), and a bag's promotions: the store's cases
// still go through them, and each keeps to the customer of its cart.
const OPEN_WRITES = [
  "POST /carts",
  "POST /carts/:id",
  "POST /carts/:id/customer",
  "POST /carts/:id/today",
  "POST /carts/:id/line-items",
  "POST /carts/:id/line-items/:id",
  "DELETE /carts/:id/line-items/:id",
  "POST /carts/:id/shipping-methods",
  "POST /carts/:id/payment-attempts",
  "POST /payment-attempts/:id/confirm",
  "POST /customers",
  "POST /customers/me",
  "POST /customers/me/addresses",
  "POST /customers/me/addresses/:id",
  "DELETE /customers/me/addresses/:id",
  "POST /customers/me/google",

  "POST /carts/:id/promotions",
  "DELETE /carts/:id/promotions",
  "POST /carts/:id/complete",
  "POST /payment-collections",
  "POST /payment-collections/:id/payment-sessions",
  "POST /payment-collections/:id/payment-sessions/:id",
] as const

// An id is a prefix, "_" and letters or digits, never a word alone. So no open path lets through a new
// route beside it, such as a word where a cart's id stands.
const ID = "[a-z_]+_[0-9A-Za-z]+"

const OPEN = OPEN_WRITES.map((route) => new RegExp(`^${route.replaceAll(":id", ID)}$`))

const READS = ["GET", "HEAD", "OPTIONS"]

/**
 * Lets a write under /store through only where the store opened it. Any other leaves Medusa's router
 * here, so it gets what a path that doesn't exist gets, whether Medusa has the route or not.
 */
export function refuseUnopenedWrites(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const open =
    READS.includes(req.method) || OPEN.some((one) => one.test(`${req.method} ${req.path}`))
  if (open) next()
  else next("router")
}
