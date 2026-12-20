import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { config } from "../config/env"
import { captureError, reportsSent } from "../lib/sentry"

// Sends Sentry one error on purpose (ADR 0150): proof that the backend's DSN works and that Sentry's
// email reaches you, before a real failure needs it. Its words hold a made-up email and mobile
// number, which must arrive as [email] and [phone]. Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/error-check.ts

export default async function errorCheck({ container }: ExecArgs): Promise<void> {
  if (config.phase !== "run" || !config.sentryDsn) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "errors_not_reported: set SENTRY_DSN, the DSN of the project named backend, then run this again"
    )
  }
  const said = `This is a check, sent at ${new Date().toISOString()}: asha@example.com, +91 98300 12345`
  captureError(new Error(said), { label: "error_check" })
  if (!(await reportsSent())) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "error-check: Sentry didn't answer within 10 seconds"
    )
  }
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info("error-check: sent. Look for error_check in Sentry's project backend, and for its email")
}
