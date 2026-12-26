import {
  AboutV1,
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
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { refuseOtherThanOwed } from "../../lib/admin-payments"
import { refuseMoreOffDelivery } from "../../lib/delivery-discounts"
import { validateUploadedImages } from "../../lib/media-validation"
import { refuseNul } from "../../lib/nul"
import { shutRoutes } from "../../lib/shut-routes"
import { typedIntoReceives, waitingForRefunds } from "../../lib/wait-for-refunds"
import { readListingValues } from "../../modules/catalog/listing-values"

/** Checks a save of a piece's facts for the values the store has at this request (ADR 0122). */
async function validateFacts(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const values = await readListingValues(req.scope.resolve(ContainerRegistrationKeys.QUERY))
  await validateAndTransformBody(productDetailsBodyFor(values))(req, res, next)
}

// The store's rules on its own Admin routes. Medusa asks for a signed-in Admin user on every route
// under /admin before these run. The facts route refuses a NUL, which Postgres can't keep, in its
// address and in a save's body. A save's body is then checked against the shared schema, and a body
// outside it answers 400 (ADR 0111). The listing values' routes keep the same two rules, and so
// does the ordering switch, whose body takes no free text to hold a NUL. Order operations' four
// routes refuse a NUL in their addresses too, a press of Create shipment has its body checked
// (ADR 0141), and a document's download has its query checked (ADR 0144). A save of About has its
// body checked against its schema, which refuses a NUL itself and names the place that holds it
// (ADR 0175). Medusa's own upload route, after Medusa has read its files, checks each photograph and
// keeps only a copy with nothing hidden in it (ADR 0115). A change to a promotion on Medusa's own
// route is refused when it would take a fixed amount off the delivery, or a bigger one (ADR 0194).
// Medusa's routes that open a change of an order, or confirm an edit or a return's pieces, wait for a
// refund or a cancellation of that order (ADR 0191), and so do those that type the pieces (ADR 0197).
// Its route that opens a payment takes only what the order owes (ADR 0192), and those that would go
// round the store's rules are shut (ADR 0195).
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
  {
    matcher: "/admin/pages/about",
    method: ["POST"],
    middlewares: [validateAndTransformBody(AboutV1)],
  },
  { matcher: "/admin/orders/:id/shipments", middlewares: [refuseNul] },
  { matcher: "/admin/orders/:id/documents", middlewares: [refuseNul] },
  { matcher: "/admin/orders/:id/parcel-return", middlewares: [refuseNul] },
  { matcher: "/admin/orders/:id/refunds", middlewares: [refuseNul] },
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
  { matcher: "/admin/payment-collections", method: ["POST"], middlewares: [refuseOtherThanOwed] },
  ...shutRoutes,
  ...waitingForRefunds,
  ...typedIntoReceives,
]
