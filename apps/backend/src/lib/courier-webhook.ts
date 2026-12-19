import { createHash, timingSafeEqual } from "node:crypto"

import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { config } from "../config/env"

// The courier webhook's token (ADR 0143). Shiprocket sends the token the owner saves beside the
// webhook's address in `x-api-key`, and its webhook carries no signature, so the token is what
// tells its calls from anyone else's. A request without it, or with another, is refused with 401
// before the workflow sees its body, and changes nothing. So is every request while the store has
// no Shiprocket settings. The two values are compared as SHA-256 digests in constant time, so
// neither their contents nor their lengths show in how long the answer takes.

const digest = (value: string) => createHash("sha256").update(value).digest()

/** Lets a courier event through to the route only when it carries the webhook's token. */
export function requireCourierToken(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const expected = config.phase === "run" ? config.shiprocket?.webhookToken : undefined
  const given = req.headers["x-api-key"]
  if (!expected || typeof given !== "string" || !timingSafeEqual(digest(given), digest(expected))) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "The courier event doesn't carry the webhook's token."
    )
  }
  next()
}
