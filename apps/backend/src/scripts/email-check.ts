import { randomUUID } from "node:crypto"

import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { config, scriptArguments } from "../config/env"
import { sendTransactionalEmail } from "../lib/send-email"

// Sends the email check through SES: proof that the backend's SES settings work, and a look at the
// frame in a real inbox. It goes to the address SES sends from, or to the one address given after
// `--`. In SES's sandbox that address must be verified too. Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/email-check.ts
//   npx medusa exec ./src/scripts/email-check.ts -- someone@example.com

export default async function emailCheck({ container }: ExecArgs): Promise<void> {
  if (config.phase !== "run" || !config.email) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "email_not_configured: set SES_REGION, SES_SENDER_EMAIL, SES_ACCESS_KEY_ID and SES_SECRET_ACCESS_KEY in apps/backend/.env, then run this again"
    )
  }
  const given = scriptArguments(process.argv)
  const to = z.email().safeParse(given[0] ?? config.email.senderEmail)
  if (given.length > 1 || !to.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "email-check takes one email address after --, or none to send to SES_SENDER_EMAIL"
    )
  }

  // A key of its own for each run, so every check sends.
  const run = randomUUID()
  const sent = await sendTransactionalEmail(container, {
    template: "email-check",
    to: to.data,
    data: { app_env: config.appEnv },
    idempotencyKey: `email-check:${run}`,
    resource: { type: "email_check", id: run },
  })
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info(`email-check: sent, SES message ${sent?.external_id} (notification ${sent?.id})`)
}
