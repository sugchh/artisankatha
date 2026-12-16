import { z } from "@medusajs/framework/zod"
import type {
  Logger,
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types"

import { sendEmailCommand, type SesClient } from "./ses"
import type { EmailTemplates } from "./templates"
import type { EmailBusiness, EmailFrame } from "./templates/layout"
import { renderEmail, type RenderedEmail } from "./templates/render"

// The email provider's way to send, kept apart from Medusa's provider class so a test can stand in
// for SES's client: it renders the template from the notification's data, guards the headers, sends
// one message, and turns any failure into a fixed label. A label never carries an address, a name
// or SES's own message: only the error's code, the template, the notification's id and the count
// of recipients.

/**
 * What the Notification module hands a provider: the whole row, its id included, though its type
 * leaves the id out.
 */
export type NotificationToSend = ProviderSendNotificationDTO & { id?: string }

type EmailSenderDeps = Readonly<{
  ses: SesClient
  /** The From address: the identity verified in SES. */
  senderEmail: string
  templates: EmailTemplates
  business: EmailBusiness
  /** The storefront's address, which serves the mark at the head of every email. */
  storefrontUrl: string
  /** Where on the storefront the mark's PNG is. */
  markPath: string
  logger: Pick<Logger, "info" | "error">
}>

// Letters, digits, "_" and "-": what an SES tag's value may hold, and so what a label may carry.
const LABEL = /^[A-Za-z0-9_-]{1,256}$/

/** A value as a log label: itself when it is a plain token, else the fallback. */
export function label(value: unknown, fallback = "unknown"): string {
  return typeof value === "string" && LABEL.test(value) ? value : fallback
}

export function createEmailSender(deps: EmailSenderDeps) {
  const { ses, senderEmail, templates, business, storefrontUrl, markPath, logger } = deps

  const from = formatAddress(business.trade_name, senderEmail)
  const replyTo = business.support.email
  const frame: EmailFrame = { business, markUrl: new URL(markPath, storefrontUrl).href }

  return {
    async send(notification: NotificationToSend): Promise<ProviderSendNotificationResultsDTO> {
      const id = label(notification.id, "none")
      const labels = `template=${label(notification.template, "invalid")} notification=${id} recipients=1`
      const refuse = (code: string): Error => {
        const line = `email not sent code=${code} ${labels}`
        logger.error(line)
        return new Error(line)
      }

      if (!notification.id) throw refuse("no_notification_id")
      const template = Object.hasOwn(templates, notification.template)
        ? templates[notification.template]
        : undefined
      if (!template) throw refuse("unknown_template")
      // A line break in an address would start a header of its own. The From is the business
      // record's name, quoted or encoded, and an address the settings checked.
      if ([notification.to, replyTo].some((address) => /[\r\n]/.test(address))) {
        throw refuse("header_injection")
      }
      // One plain address, so the count in the labels is true: no list, no name before it.
      if (!z.email().safeParse(notification.to).success) throw refuse("invalid_recipient")
      const data = template.data.safeParse(notification.data ?? {})
      if (!data.success) throw refuse("invalid_data")

      let rendered: RenderedEmail
      try {
        rendered = await renderEmail(template.compose(data.data), frame)
      } catch {
        throw refuse("render_failed")
      }
      const tags = { template: notification.template, notification: id }
      const output = await ses
        .send(sendEmailCommand({ from, to: notification.to, replyTo, ...rendered, tags }))
        .catch((error: unknown) => {
          // An SDK error's name is SES's error code. Its message may quote an address, so it never
          // goes further.
          throw refuse(label(error instanceof Error ? error.name : undefined))
        })
      if (!output.MessageId) throw refuse("no_message_id")
      logger.info(`email sent ${labels}`)
      return { id: output.MessageId }
    },
  }
}

// A From header's name: in quotes when it is printable ASCII, else as an RFC 2047 encoded word,
// which SES asks for any other character.
function formatAddress(name: string, address: string): string {
  const display = /^[\x20-\x7e]*$/.test(name)
    ? `"${name.replace(/["\\]/g, "\\$&")}"`
    : `=?UTF-8?B?${Buffer.from(name, "utf8").toString("base64")}?=`
  return `${display} <${address}>`
}
