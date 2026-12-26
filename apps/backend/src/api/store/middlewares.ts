import {
  AccountOrdersQuery,
  AvailabilityQuery,
  CatalogQuery,
  GoogleConnectBody,
  PaymentAttemptBody,
  PaymentAttemptConfirmBody,
  PincodeQuery,
  STORE_FIELDS,
} from "@artisankatha/shared"
import {
  allowFields,
  validateAndTransformBody,
  validateAndTransformQuery,
  type MiddlewareRoute,
} from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { retrieveTransformQueryConfig } from "@medusajs/medusa/api/store/carts/query-config"
import { StoreGetCartsCart } from "@medusajs/medusa/api/store/carts/validators"

import { refuseOddAccountAddresses, refuseOddCartAddresses } from "../../lib/addresses"
import {
  refuseCartMetadata,
  refuseGuestCarts,
  refuseOthersAttempts,
  refuseOthersCarts,
  refuseOthersCollections,
  refusePartPieces,
  refuseUnsoldPieces,
} from "../../lib/carts"
import { refusePaymentsWhilePaused } from "../../lib/ordering"
import { refuseEndedSessions } from "../../lib/password"
import { refuseOthersOrders } from "../../lib/orders"
import {
  rateLimitByCustomer,
  rateLimitByIp,
  rateLimitByLinkedOrder,
  rateLimitByPathId,
} from "../../lib/rate-limit"
import { refuseUnservedPins } from "../../lib/serviceability"
import { refuseUnopenedWrites } from "../../lib/store-writes"
import { requireCashSessionTurnstile, requireCodTurnstile } from "../../lib/turnstile"

/** A bag as its page opens: Medusa's own fields, and from the checkout whether it is paid for already. */
const OpenedBagQuery = StoreGetCartsCart.extend({ payment: z.literal("true").optional() })

// The store's rules on Medusa's own Store API routes. The first shuts every write that the store
// didn't open, Medusa's returns and order transfers among them (ADR 0195). A matcher without a method
// covers every route under it, so the cart's own rule reaches its read, its update, its lines, its
// delivery, its transfer and its order, and a payment collection's the payment sessions under it. With
// a method, Medusa matches that path alone: a new payment collection names its cart in the body (ADR
// 0098), and each write that holds an address is read by the checkout's rule after the cart's owner is
// checked (ADR 0099). A bag with a piece that the shop doesn't sell any more takes no new address, and
// moves to no account, and the store's own read of a bag as its page opens takes the fields that
// Medusa's takes (ADR 0194). The store's own cash route takes a signed-in
// account's cart alone, counts each press by the shopper's address and by the cart, reads its body
// (ADR 0100), then asks Cloudflare about the security check's token, solved for the cart in the
// path, before anything is held (ADR 0135); paying online starts there too (ADR 0137). Confirming a
// payment counts each call by the shopper's address, answers the customer whose cart the attempt
// holds alone, and only then counts the call against the attempt and reads its body, so a stranger
// can't spend an attempt's count. Reading an attempt, as the page that waits for a payment does,
// counts by the address alone and answers the same customer alone (ADR 0138). A cart's metadata
// and a line's reach the order, and the payment attempt's own ride there, so Medusa's cart and
// line writes take none, and they take whole pieces alone (ADR 0195). A cash session on Medusa's
// own route needs the token too. An order answers its own customer alone (ADR 0101). The catalogue's own route checks its query
// against the shared schema, and answers 400 for a query outside it (ADR 0110), as the
// availability route does, whose viewer's cart must be the caller's own (ADR 0137). The delivery
// check counts each request by the shopper's address before it reads the query, so a malformed
// request spends the same count, and a bag it asks about must be the caller's own: each rule on a
// cart reads its id where the route's handler does, the delivery check's in its query alone. A
// payment doesn't start while ordering is paused (ADR 0126), nor for a bag whose PIN code no
// courier serves. A shopper's token issued before the account's password was saved, or of an account that
// was closed, is refused on every route (ADRs 0131 and 0215). Medusa's own cart routes allow every cart path the storefront reads but the delivery
// address's metadata, which holds the landmark, so they allow the shared list (ADR 0136). The
// account's page of orders checks its query against the shared schema, and Connect Google its body,
// after the shopper's address counts the press. An invoice's download counts each customer's
// downloads, since each renders the PDF again (ADR 0140), and the order link's counts the order its
// token names (ADR 0145).
export const storeMiddlewares: MiddlewareRoute[] = [
  { matcher: "/store", middlewares: [refuseUnopenedWrites, refuseEndedSessions] },
  { matcher: "/store/carts", middlewares: [allowFields([...STORE_FIELDS.carts])] },
  { matcher: "/store/carts/:id", middlewares: [refuseOthersCarts((req) => req.params.id)] },
  { matcher: "/store/orders/:id", middlewares: [refuseOthersOrders] },
  { matcher: "/store/payment-collections/:id", middlewares: [refuseOthersCollections] },
  {
    matcher: "/store/catalog",
    method: ["GET"],
    middlewares: [validateAndTransformQuery(CatalogQuery, {})],
  },
  {
    matcher: "/store/availability",
    method: ["GET"],
    middlewares: [
      validateAndTransformQuery(AvailabilityQuery, {}),
      refuseOthersCarts((req) => req.validatedQuery.cart_id),
    ],
  },
  {
    matcher: "/store/customers/me/orders",
    method: ["GET"],
    middlewares: [validateAndTransformQuery(AccountOrdersQuery, {})],
  },
  {
    matcher: "/store/customers/me/orders/:id/invoice",
    method: ["GET"],
    middlewares: [rateLimitByCustomer("invoice_download:customer")],
  },
  {
    matcher: "/store/order-links/:token/invoice",
    method: ["GET"],
    middlewares: [rateLimitByLinkedOrder("invoice_download:order")],
  },
  {
    matcher: "/store/customers/me/google",
    method: ["POST"],
    middlewares: [rateLimitByIp("google_connect:ip"), validateAndTransformBody(GoogleConnectBody)],
  },
  {
    matcher: "/store/pincodes/:pincode",
    method: ["GET"],
    middlewares: [
      rateLimitByIp("pincode_lookup:ip"),
      validateAndTransformQuery(PincodeQuery, {}),
      refuseOthersCarts((req) => req.validatedQuery.cart_id),
    ],
  },
  {
    matcher: "/store/carts/:id/payment-attempts",
    method: ["POST"],
    middlewares: [
      refuseGuestCarts,
      rateLimitByIp("payment_attempt_start:ip"),
      rateLimitByPathId("payment_attempt_start:cart"),
      validateAndTransformBody(PaymentAttemptBody),
      requireCodTurnstile(),
    ],
  },
  {
    matcher: "/store/payment-attempts/:id",
    method: ["GET"],
    middlewares: [rateLimitByIp("payment_attempt_read:ip"), refuseOthersAttempts],
  },
  {
    matcher: "/store/payment-attempts/:id/confirm",
    method: ["POST"],
    middlewares: [
      rateLimitByIp("payment_attempt_confirm:ip"),
      refuseOthersAttempts,
      rateLimitByPathId("payment_attempt_confirm:attempt"),
      validateAndTransformBody(PaymentAttemptConfirmBody),
    ],
  },
  {
    matcher: "/store/payment-collections",
    method: ["POST"],
    middlewares: [refuseOthersCarts((req) => req.body?.cart_id)],
  },
  {
    matcher: "/store/payment-collections/:id/payment-sessions",
    method: ["POST"],
    middlewares: [refusePaymentsWhilePaused, refuseUnservedPins, requireCashSessionTurnstile()],
  },
  {
    matcher: "/store/carts",
    method: ["POST"],
    middlewares: [refuseCartMetadata, refusePartPieces, refuseOddCartAddresses],
  },
  {
    matcher: "/store/carts/:id",
    method: ["POST"],
    middlewares: [refuseCartMetadata, refuseOddCartAddresses, refuseUnsoldPieces],
  },
  { matcher: "/store/carts/:id/customer", method: ["POST"], middlewares: [refuseUnsoldPieces] },
  {
    matcher: "/store/carts/:id/today",
    method: ["POST"],
    middlewares: [validateAndTransformQuery(OpenedBagQuery, retrieveTransformQueryConfig)],
  },
  {
    matcher: "/store/carts/:id/line-items",
    method: ["POST"],
    middlewares: [refuseCartMetadata, refusePartPieces],
  },
  {
    matcher: "/store/carts/:id/line-items/:line_id",
    method: ["POST"],
    middlewares: [refuseCartMetadata, refusePartPieces],
  },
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
