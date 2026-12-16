import { BUSINESS, EMAIL_MARK_PATH } from "@artisankatha/shared"
import type {
  Logger,
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types"
import { AbstractNotificationProviderService } from "@medusajs/framework/utils"

import type { EmailSettings } from "../../config/env"
import { createEmailSender } from "./sender"
import { createSesClient } from "./ses"
import { EMAIL_TEMPLATES } from "./templates"

// The store's one notification provider, for the channel `email`: templates written in React, sent
// through Amazon SES (ADR 0127). medusa-config.ts registers it with the id `email` and passes SES's
// settings and the storefront's address, which serves the mark every email opens with. The From
// name and the Reply-To come from the business record.

export type EmailProviderOptions = Readonly<{
  channels: string[]
  ses: EmailSettings
  storefrontUrl: string
}>

export default class EmailProviderService extends AbstractNotificationProviderService {
  static identifier = "email"

  private readonly sender: ReturnType<typeof createEmailSender>

  constructor({ logger }: { logger: Logger }, options: EmailProviderOptions) {
    super()
    this.sender = createEmailSender({
      ses: createSesClient(options.ses),
      senderEmail: options.ses.senderEmail,
      templates: EMAIL_TEMPLATES,
      business: BUSINESS,
      storefrontUrl: options.storefrontUrl,
      markPath: EMAIL_MARK_PATH,
      logger,
    })
  }

  async send(
    notification: ProviderSendNotificationDTO
  ): Promise<ProviderSendNotificationResultsDTO> {
    return this.sender.send(notification)
  }
}
