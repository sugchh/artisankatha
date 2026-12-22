import type { MedusaContainer, NotificationDTO } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import type { EmailData, EmailTemplateName } from "../modules/email/templates"
import { reportFollowUp } from "./report"
import { captureError } from "./sentry"
import type { Run } from "./tries"

// How the backend sends an email (ADR 0127): one notification on the channel `email`, under a key
// of its own that says which email it is, such as `order-confirmed:<order id>`, with the record it
// is about. The email provider renders it and sends it. Medusa's Notification module sends nothing
// for a key it has already sent, so an event that runs twice still sends one email. A key whose
// send failed is sent again on its own row. A send that fails throws, so the event bus tries the
// subscriber that asked for it again (ADR 0164). It goes to Sentry with the email's template, the
// record it is about and its order, once no try is left: a script and a request have only the one.

export type TransactionalEmail<Name extends EmailTemplateName> = Readonly<{
  template: Name
  to: string
  data: EmailData<Name>
  /** One for each email, the template's name, a colon and what makes it this one. */
  idempotencyKey: string
  /** The record the email is about: an order, a refund, a customer. */
  resource: Readonly<{ type: string; id: string }>
  /** The order, when the record is another: a failure names it, since Admin opens an order by it. */
  orderId?: string
}>

/**
 * Sends one email. Returns its new notification row, or nothing when its key has a row already:
 * one that was sent, or one that failed and was sent again just now (Medusa 2.23.1 answers a
 * resend with nothing, though it updates the row).
 */
export async function sendTransactionalEmail<Name extends EmailTemplateName>(
  container: MedusaContainer,
  email: TransactionalEmail<Name>,
  { lastTry = true }: Run = {}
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
    // The provider logs why SES didn't take it (modules/email/sender.ts).
    if (lastTry) captureError(error, { label: "email_not_sent", ...namesOf(email) })
    throw error
  }
}

/** What a failure calls an email that wasn't sent, or a run's two: the record it is about names it. */
type EmailNames = Readonly<{ template: string }> &
  Pick<TransactionalEmail<EmailTemplateName>, "resource" | "orderId">

function namesOf({ template, resource, orderId }: EmailNames): Record<string, string> {
  return { template, [resource.type]: resource.id, ...(orderId && { order: orderId }) }
}

/**
 * Works out an email before its send: reads its record, and writes what the email says of it. A
 * failure here is an email nobody got, as a failed send is, so it goes under the same label, with
 * what is known of the email by then.
 */
export async function composeEmail<Composed>(
  container: MedusaContainer,
  run: Run | undefined,
  names: () => EmailNames,
  compose: () => Promise<Composed>
): Promise<Composed> {
  try {
    return await compose()
  } catch (error) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    reportFollowUp(logger, "email_not_sent", namesOf(names()), error, run)
    throw error
  }
}
