import type { MiddlewareRoute } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

// Routes of Medusa's own Admin API that the store has shut, since each goes round a rule of its orders'
// money (ADR 0170). Some have a button in Admin, so what a refusal says is what the
// operator reads there. What Medusa's own workflows do from inside, such as the credit line of a refund,
// passes none of these.

const refuse = (words: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, words)

const shut = (matcher: string, words: string): MiddlewareRoute => ({
  matcher,
  method: ["POST"],
  middlewares: [
    () => {
      throw refuse(words)
    },
  ],
})

export const shutRoutes: MiddlewareRoute[] = [
  // Adds what is owed back to the order's total, and nobody gets any money. Admin's refund form offers it
  // only beside Medusa's loyalty plugin, which the store hasn't got.
  shut(
    "/admin/orders/:id/credit-lines",
    "Nothing was saved. The store has no store credit, and this would end what the order owes with " +
      "no money going back. Refund the order's payment instead, under Payments on its page."
  ),
]
