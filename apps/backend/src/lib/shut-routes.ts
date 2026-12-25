import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

// Routes of Medusa's own Admin API that the store has shut, since each goes round a rule of its orders'
// money or parcels (ADRs 0191, 0192, 0194, 0195 and 0208). Some have a button in Admin, so what a refusal
// says is what the operator reads there. What Medusa's own workflows do from inside, such as the credit line
// of a refund, passes none of these.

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

/**
 * Refuses the switch "Carry over promotions" of Admin's claim and exchange forms, which Medusa takes on
 * an edit and a return too. Switched off, it goes through, and so does anything else of the change.
 */
function refuseCarriedPromotions(
  req: MedusaRequest<Readonly<{ carry_over_promotions?: boolean | null }>>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  if (!req.validatedBody.carry_over_promotions) return next()
  throw refuse(
    "Nothing was saved. An order keeps the prices that it was placed at. With Carry over promotions " +
      "on, Medusa works its promotions out again, and one that has ended would take its discount back " +
      "from the shopper. Switch it off again."
  )
}

const NO_NEW_PIECE =
  "The store can't send a new piece on a claim or an exchange. Take the return, and have the shopper " +
  "order again."

const NO_OTHER_DELIVERY =
  "Nothing was saved. The store charges delivery once, as the shopper orders, and can't add another to " +
  "an order. Leave it out, and go on."

export const shutRoutes: MiddlewareRoute[] = [
  // Adds what is owed back to the order's total, and nobody gets any money. Admin's refund form offers it
  // only beside Medusa's loyalty plugin, which the store hasn't got.
  shut(
    "/admin/orders/:id/credit-lines",
    "Nothing was saved. The store has no store credit, and this would end what the order owes with " +
      "no money going back. Refund the order's payment instead, under Payments on its page."
  ),
  {
    matcher: "/admin/order-changes/:id",
    method: ["POST"],
    middlewares: [refuseCarriedPromotions],
  },
  // An order made of a draft has no payment, and no shopper placed it.
  shut(
    "/admin/draft-orders",
    "Nothing was saved. The store makes no draft orders, since one could become an order that nobody " +
      "has paid for. Have the shopper order in the shop, online or in cash."
  ),
  // Nor is one from before made an order, or changed. It can be deleted.
  shut(
    "/admin/draft-orders/*",
    "Nothing was saved. The store makes no order of a draft, since nobody has paid for it. Delete the " +
      "draft, and have the shopper order in the shop, online or in cash."
  ),
  // A fulfilment by itself, beside the routes of its order that Admin's page uses. Its cancel cancelled the
  // courier and left the order fulfilled, so the next press booked a courier that no fulfilment had.
  shut(
    "/admin/fulfillments/*",
    "Nothing was changed. A parcel is cancelled, shipped or delivered on its order's page, which keeps " +
      "the order, the courier and the store's own record together. Press the button there."
  ),
  // Every write under it: any workflow run by its name, and a step of one ended.
  shut(
    "/admin/workflows-executions/*",
    "Nothing was run. The store runs its workflows by itself, and one that is run or finished by hand " +
      "goes round the store's checks. Use Admin's own button for what you want to do."
  ),
  // The store ships neither a claim nor an exchange, so neither takes a piece to send. The pieces that come
  // back on one are taken, and an edit takes a new piece (`added-piece.ts`).
  shut("/admin/claims/:id/outbound/items", NO_NEW_PIECE),
  shut("/admin/exchanges/:id/outbound/items", NO_NEW_PIECE),
  // Medusa taxes a delivery that joins an order by itself, without the pieces whose GST rate it follows, so
  // the store's provider has no rate for it (`gst-tax-context.ts`).
  ...[
    "/admin/order-edits/:id/shipping-method",
    "/admin/returns/:id/shipping-method",
    "/admin/claims/:id/inbound/shipping-method",
    "/admin/claims/:id/outbound/shipping-method",
    "/admin/exchanges/:id/inbound/shipping-method",
    "/admin/exchanges/:id/outbound/shipping-method",
  ].map((matcher) => shut(matcher, NO_OTHER_DELIVERY)),
]
