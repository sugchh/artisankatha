import {
  errorHandler,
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

/** What a refusal may carry beside its code: the seconds until a limit lets the caller try again. */
export type RefusalDetails = Readonly<{ retry_after?: number }>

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
    super(MedusaError.Types.NOT_ALLOWED, customerMessage(code), code)
  }
}

// The backend's end of the refusal codes (ADR 0075). An error that carries one of the shared
// codes, such as Medusa's own stock check, gets the shared status, the code and the shared words.
// Medusa's own handler would send Medusa's wording, and it picks the status from the error's type
// alone. So this handler runs first, and hands every other error to Medusa's handler unchanged.
// The old store's handler also reports a 5xx to Sentry, which comes in its own lesson.
export const handleError: MedusaErrorHandlerFunction = (error, req, res, next) => {
  if (!MedusaError.isMedusaError(error) || !isErrorCode(error.code)) {
    errorHandler()(error, req, res, next)
    return
  }

  const code = error.code
  const { status } = ERROR_CODES[code]
  const body: ErrorBody = { type: error.type, code, message: customerMessage(code) }
  // HTTP's own way to say when to try again (RFC 9110, section 10.2.3).
  const retryAfter = error instanceof Refusal ? error.details?.retry_after : undefined
  if (retryAfter !== undefined) res.set("Retry-After", String(retryAfter))
  // Fixed labels only: the code, the status, the method and the route's pattern. Never the path,
  // which carries a cart's id.
  req.scope
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info([code, status, req.method, routePattern(req)].join(" ").trimEnd())
  res.status(status).json(body)
}

/** The pattern of the route that matched, such as `/store/carts/:id/line-items`. Empty if none did. */
function routePattern(req: MedusaRequest): string {
  const route: unknown = req.route?.path
  return typeof route === "string" ? route : ""
}
