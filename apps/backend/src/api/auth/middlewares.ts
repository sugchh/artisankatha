import { validateAndTransformBody, type MiddlewareRoute } from "@medusajs/framework/http"
import { RegisterBody } from "@artisankatha/shared"

import { requireOpenRegistration, requireRegistration } from "../../lib/registration"

// The store's rules on Medusa's own auth routes, each where Medusa lacks it (ADR 0089). Medusa's
// register route reads the kind of account and the provider from the path, decoded, so the matcher
// is the route's own pattern: a literal path would miss /auth/user/… and /auth/%63ustomer/….
// Sign in and the limits on tries join later.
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
]
