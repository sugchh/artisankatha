import { validateAndTransformBody, type MiddlewareRoute } from "@medusajs/framework/http"
import { RegisterBody, SignInBody } from "@artisankatha/shared"

import {
  limitCodeConfirms,
  limitCodeRequests,
  requireEmailCodes,
  requireOpenRegistration,
  requireRegistration,
} from "../../lib/registration"
import { refuseOtherSignIns, refuseRenewals, refuseShopperSessions } from "../../lib/sign-in"

// The store's rules on Medusa's own auth routes, each where Medusa lacks it (ADR 0089). Medusa's
// register route reads the kind of account and the provider from the path, decoded, so the matcher
// is the route's own pattern: a literal path would miss /auth/user/… and /auth/%63ustomer/….
// Sign in is the store's own route, which parses its body here; on Medusa's sign-in pattern a
// password goes to Admin's sign-in alone (ADR 0093). A token is swapped only before it names an
// account, and only Admin's token makes a session (ADR 0094). Medusa's code routes take the
// store's emailed code alone, a new code counts against Register's rows, and each try at a code
// against its email's own (ADR 0130).
export const authMiddlewares: MiddlewareRoute[] = [
  {
    matcher: "/auth/:actor_type/:auth_provider/register",
    method: ["POST"],
    middlewares: [
      requireOpenRegistration,
      validateAndTransformBody(RegisterBody),
      requireRegistration,
    ],
  },
  {
    matcher: "/auth/customer/emailpass",
    method: ["POST"],
    middlewares: [validateAndTransformBody(SignInBody)],
  },
  {
    matcher: "/auth/verification/request",
    method: ["POST"],
    middlewares: [requireEmailCodes, limitCodeRequests],
  },
  {
    matcher: "/auth/verification/confirm",
    method: ["POST"],
    middlewares: [requireEmailCodes, limitCodeConfirms],
  },
  {
    matcher: "/auth/token/refresh",
    method: ["POST"],
    middlewares: [refuseRenewals],
  },
  {
    matcher: "/auth/session",
    method: ["POST"],
    middlewares: [refuseShopperSessions],
  },
  {
    matcher: "/auth/:actor_type/:auth_provider",
    method: ["GET", "POST"],
    middlewares: [refuseOtherSignIns],
  },
]

