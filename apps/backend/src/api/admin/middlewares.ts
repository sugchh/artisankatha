import {
  ChangeListingValueBody,
  NewValueV1,
  OrderDocumentQuery,
  OrderingBody,
  ShipmentBody,
  productDetailsBodyFor,
} from "@artisankatha/shared"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
  type MiddlewareRoute,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { refuseMoreOffDelivery } from "../../lib/delivery-discounts"
import { validateUploadedImages } from "../../lib/media-validation"
import { refuseNul } from "../../lib/nul"
import { waitingForRefunds } from "../../lib/wait-for-refunds"
import { readListingValues } from "../../modules/catalog/listing-values"

/** Checks a save of a piece's facts for the values the store has at this request (ADR 0122). */
async function validateFacts(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const values = await readListingValues(req.scope.resolve(ContainerRegistrationKeys.QUERY))
  await validateAndTransformBody(productDetailsBodyFor(values))(req, res, next)
}

/**
 * Refuses the store credit that Admin's refund form offers beside the payment (ADR 0170). Medusa's
 * route for it adds what is owed back to the order's total, and nobody gets any money.
 */
function refuseStoreCredit() {
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    "Nothing was saved. The store has no store credit, and this would end what the order owes with " +
      "no money going back. Choose Payment method in the same form, select the payment, and press Save."
  )
}

// The store's rules on its own Admin routes. Medusa asks for a signed-in Admin user on every route
// under /admin before these run. The facts route refuses a NUL, which Postgres can't keep, in its
// address and in a save's body. A save's body is then checked against the shared schema, and a body
// outside it answers 400 (ADR 0111). The listing values' routes keep the same two rules, and so
// does the ordering switch, whose body takes no free text to hold a NUL. Order operations' two
// routes refuse a NUL in their addresses too, a press of Create shipment has its body checked
// (ADR 0141), and a document's download has its query checked (ADR 0144). Medusa's own upload
// route, after Medusa has read its files, checks each photograph and keeps only a copy with nothing
// hidden in it (ADR 0115). A change to a promotion on Medusa's own route is refused when it would take
// a fixed amount off the delivery, or a bigger one (ADR 0173). Medusa's routes that open a change of an
// order, or confirm an edit, wait for a refund or a cancellation of that order, and its route for store
// credit is refused (ADR 0170).
export const adminMiddlewares: MiddlewareRoute[] = [
  { matcher: "/admin/products/:id/details", middlewares: [refuseNul] },
  {
    matcher: "/admin/products/:id/details",
    method: ["POST"],
    middlewares: [validateFacts],
  },
  { matcher: "/admin/listing-values", middlewares: [refuseNul] },
  {
    matcher: "/admin/listing-values",
    method: ["POST"],
    middlewares: [validateAndTransformBody(NewValueV1)],
  },
  {
    matcher: "/admin/listing-values/:key",
    method: ["POST"],
    middlewares: [validateAndTransformBody(ChangeListingValueBody)],
  },
  {
    matcher: "/admin/ordering",
    method: ["POST"],
    middlewares: [validateAndTransformBody(OrderingBody)],
  },
  { matcher: "/admin/orders/:id/shipments", middlewares: [refuseNul] },
  { matcher: "/admin/orders/:id/documents", middlewares: [refuseNul] },
  {
    matcher: "/admin/orders/:id/shipments",
    method: ["POST"],
    middlewares: [validateAndTransformBody(ShipmentBody)],
  },
  {
    matcher: "/admin/orders/:id/documents/:kind",
    method: ["GET"],
    middlewares: [validateAndTransformQuery(OrderDocumentQuery, {})],
  },
  { matcher: "/admin/uploads", method: ["POST"], middlewares: [validateUploadedImages] },
  { matcher: "/admin/promotions/:id", method: ["POST"], middlewares: [refuseMoreOffDelivery] },
  { matcher: "/admin/orders/:id/credit-lines", method: ["POST"], middlewares: [refuseStoreCredit] },
  ...waitingForRefunds,
]
