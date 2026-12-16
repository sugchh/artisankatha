import { BUSINESS, EMAIL_MARK_PATH } from "@artisankatha/shared"
import type { Logger } from "@medusajs/framework/types"

import type { EmailSettings } from "../../config/env"
import { createEmailSender } from "./sender"
import { createSesClient } from "./ses"
import { emailCode } from "./templates/email-code"
import { passwordReset } from "./templates/password-reset"

// The two account emails that carry a secret: Register's code (ADR 0130) and the password link (ADR
// 0131). Medusa's Notification module keeps each email's data on its row, where Admin and every
// backup could read it, so these two go straight to SES through the frame's own sender. They are no
// entry of EMAIL_TEMPLATES, so no notification can carry them either.

export const ACCOUNT_EMAIL_TEMPLATES = {
  "email-code": emailCode,
  "password-reset": passwordReset,
} as const

export type AccountEmailSender = ReturnType<typeof createEmailSender>

/** A sender for the account emails, through SES on the settings given. */
export function createAccountEmailSender(
  ses: EmailSettings,
  storefrontUrl: string,
  logger: Pick<Logger, "info" | "error">
): AccountEmailSender {
  return createEmailSender({
    ses: createSesClient(ses),
    senderEmail: ses.senderEmail,
    templates: ACCOUNT_EMAIL_TEMPLATES,
    business: BUSINESS,
    storefrontUrl,
    markPath: EMAIL_MARK_PATH,
    logger,
  })
}
