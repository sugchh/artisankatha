import type { MedusaContainer, NotificationDTO } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import type { EmailData, EmailTemplateName } from "../modules/email/templates"
import { captureError } from "./sentry"

// How the backend sends an email (ADR 0127): one notification on the channel `email`, under a key
// of its own that says which email it is, such as `order-confirmed:<order id>`, with the record it
// is about. The email provider renders it and sends it. Medusa's Notification module sends nothing
// for a key it has already sent, so an event that runs twice still sends one email. A key whose
// send failed is sent again on its own row. A send that fails goes to Sentry with the email's
// template and the record it is about, and throws. Nothing tries it again by itself: Medusa's local
// event bus doesn't, so each failure is an email nobody got (ADR 0150).

type TransactionalEmail<Name extends EmailTemplateName> = Readonly<{
  template: Name
  to: string
  data: EmailData<Name>
  /** One for each email, the template's name, a colon and what makes it this one. */
  idempotencyKey: string
  /** The record the email is about: an order, a refund, a customer. */
  resource: Readonly<{ type: string; id: string }>
}>

/**
 * Sends one email. Returns its new notification row, or nothing when its key has a row already:
 * one that was sent, or one that failed and was sent again just now (Medusa 2.23.1 answers a
 * resend with nothing, though it updates the row).
 */
export async function sendTransactionalEmail<Name extends EmailTemplateName>(
  container: MedusaContainer,
  email: TransactionalEmail<Name>
): Promise<NotificationDTO | undefined> {
  const { template, resource } = email
  try {
    return await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: email.to,
      channel: "email",
      template,
      data: email.data,
      idempotency_key: email.idempotencyKey,
      resource_type: resource.type,
      resource_id: resource.id,
    })
  } catch (error) {
    captureError(error, { label: "email_not_sent", template, [resource.type]: resource.id })
    throw error
  }
}
