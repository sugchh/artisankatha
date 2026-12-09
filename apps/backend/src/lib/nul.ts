import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

/** True when a value holds a NUL character anywhere: in a string, a key, or a list. */
function holdsNul(value: unknown): boolean {
  const pending = [value]
  while (pending.length > 0) {
    const next = pending.pop()
    if (typeof next === "string" && next.includes("\0")) return true
    if (typeof next === "object" && next !== null) {
      for (const [key, item] of Object.entries(next)) {
        if (key.includes("\0")) return true
        pending.push(item)
      }
    }
  }
  return false
}

/**
 * Refuses a request that holds a NUL character in its URL or its body (ADR 0099). Postgres keeps no
 * NUL in text, so Medusa would answer the request with a 500, a read and a search too. A URL carries
 * a NUL only as %00, in its path or its query.
 */
export function refuseNul(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  if (/%00/i.test(req.originalUrl) || holdsNul(req.body)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "This request holds a NUL character, which the store can't keep."
    )
  }
  next()
}
