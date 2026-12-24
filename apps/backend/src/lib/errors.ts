import {
  errorHandler,
  getHttpResponseFromError,
  type MedusaErrorHandlerFunction,
  type MedusaRequest,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  ERROR_CODES,
  customerMessage,
  isErrorCode,
  type ErrorBody,
  type ErrorCode,
} from "@artisankatha/shared"

import { captureError } from "./sentry"

/**
 * What a refusal may carry beside its code: the seconds until a limit lets the caller try again,
 * why an emailed code or a bag was refused, and how an account that holds an email signs in.
 */
export type RefusalDetails = Readonly<{
  retry_after?: number
  reason?: string
  sign_in?: "password" | "google"
}>

/**
 * A refusal with a shared code, and the details it may carry. Its status comes from the code, as
 * Medusa's own stock error does.
 */
export class Refusal extends MedusaError {
  declare code: ErrorCode

  constructor(
    code: ErrorCode,
    readonly details?: RefusalDetails
  ) {
    super(MedusaError.Types.NOT_ALLOWED, customerMessage(code, details), code)
  }
}

/**
 * The refusal of a bag at the checkout for a piece that none is left of, or that the shop doesn't sell any
 * more (ADR 0173): its words send the shopper to the bag to take it out.
 */
export const pieceGone = () => new Refusal("insufficient_inventory", { reason: "gone" })

// The backend's end of the refusal codes (ADR 0075). An error that carries one of the shared
// codes, such as Medusa's own stock check, gets the shared status, the code and the shared words.
// Medusa's own handler would send Medusa's wording, and it picks the status from the error's type
// alone. So this handler runs first, and hands every other error to Medusa's handler unchanged.
// An error that Medusa answers with a 5xx is one nobody refused on purpose, so it goes to Sentry
// first, under the method, the route's pattern and the status (ADR 0150). A shared code is a refusal
// the store chose, whatever its status, and a 4xx is the caller's: neither goes.
export const handleError: MedusaErrorHandlerFunction = (error, req, res, next) => {
  if (!MedusaError.isMedusaError(error) || !isErrorCode(error.code)) {
    const { statusCode } = getHttpResponseFromError(error)
    if (statusCode >= 500) {
      const { method } = req
      captureError(error, { method, route: routePattern(req), status: String(statusCode) })
    }
    errorHandler()(error, req, res, next)
    return
  }

  const code = error.code
  const { status } = ERROR_CODES[code]
  const said = detailsOf(error)
  const body: ErrorBody = {
    type: error.type,
    code,
    message: customerMessage(code, said),
    details: reasons(said),
  }
  // HTTP's own way to say when to try again (RFC 9110, section 10.2.3).
  const retryAfter = said?.retry_after
  if (retryAfter !== undefined) res.set("Retry-After", String(retryAfter))
  // Fixed labels only: the code, the status, the method and the route's pattern. Never the path,
  // which carries a cart's id.
  req.scope
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info([code, status, req.method, routePattern(req)].join(" ").trimEnd())
  res.status(status).json(body)
}

/**
 * A refusal's details, the known ones alone. A Refusal thrown inside a Medusa workflow, such as the
 * emailed code's, reaches the handler as a plain copy of itself: its details, but not its class.
 */
function detailsOf(error: unknown): RefusalDetails | undefined {
  const details = (error as { details?: Record<string, unknown> }).details
  if (typeof details !== "object" || details === null) return undefined
  const { retry_after, reason, sign_in } = details
  return {
    ...(typeof retry_after === "number" && { retry_after }),
    ...(typeof reason === "string" && { reason }),
    ...((sign_in === "password" || sign_in === "google") && { sign_in }),
  }
}

/**
 * What a refusal's body says beside its code: why it was refused and how the account signs in. The
 * seconds to wait go in Retry-After. None, when there is nothing to say.
 */
function reasons(details: RefusalDetails | undefined): ErrorBody["details"] {
  const { retry_after: _, ...said } = details ?? {}
  return Object.keys(said).length > 0 ? said : undefined
}

/** The pattern of the route that matched, such as `/store/carts/:id/line-items`. Empty if none did. */
function routePattern(req: MedusaRequest): string {
  const route: unknown = req.route?.path
  return typeof route === "string" ? route : ""
}

/**
 * An error in the words a failure's log line gives (lib/report.ts). A MedusaError's message is the
 * store's or Medusa's own sentence. Any other error gives only its name and code, such as
 * `DriverException 57014`, as a database error's message holds its query and every value bound to
 * it, a buyer's name and address among them. A workflow rejects with a plain copy of its error,
 * which keeps the MedusaError's mark.
 */
export function causeOf(error: unknown): string {
  if (typeof error !== "object" || error === null) return "unknown error"
  const { message, name, code } = error as { message?: unknown; name?: unknown; code?: unknown }
  if (MedusaError.isMedusaError(error) && typeof message === "string") return message
  const words = [name, code].filter((word) => typeof word === "string" || typeof word === "number")
  return words.length > 0 ? words.join(" ") : "unknown error"
}
