import { validateAndTransformBody, type MiddlewareRoute } from "@medusajs/framework/http"
import { RegisterBody, SignInBody } from "@artisankatha/shared"

import { requireOpenRegistration, requireRegistration } from "../../lib/registration"
import { refuseOtherSignIns } from "../../lib/sign-in"

// The store's rules on Medusa's own auth routes, each where Medusa lacks it (ADR 0089). Medusa's
// register route reads the kind of account and the provider from the path, decoded, so the matcher
// is the route's own pattern: a literal path would miss /auth/user/… and /auth/%63ustomer/….
// Sign in is the store's own route, which parses its body here; on Medusa's sign-in pattern a
// password goes to Admin's sign-in alone (ADR 0093).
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
    matcher: "/auth/:actor_type/:auth_provider",
    method: ["GET", "POST"],
    middlewares: [refuseOtherSignIns],
  },
]
