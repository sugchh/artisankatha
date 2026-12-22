import type {
  INotificationModuleService,
  MedusaContainer,
  NotificationDTO,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import type { EmailData, EmailTemplateName } from "../modules/email/templates"
import { runUnderLock, type LockTimes } from "./locks"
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
//
// Each email goes under a lock on its key, so two runs never send the same one at once. A backend
// that dies while it sends leaves the row `pending`, and the next run that gets the lock sends the
// email again. SES may have taken the first one, so a shopper can get it twice (ADR 0164).

/**
 * A run waits longer for an email that another is sending than an ordinary send takes, so it finds
 * the email sent. The lock of a backend that died is gone within 30 seconds, and a run that met it
 * is tried again a minute later (lib/tries.ts).
 */
const EMAIL_LOCK: LockTimes = { timeout: 5, expire: 30 }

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
 * one that was sent, or one that failed or was left `pending` and was sent again just now (Medusa
 * 2.23.1 answers a resend with nothing, though it updates the row). Throws `EmailUnderWay` when
 * another run is sending it.
 */
export async function sendTransactionalEmail<Name extends EmailTemplateName>(
  container: MedusaContainer,
  email: TransactionalEmail<Name>,
  { lastTry = true }: Run = {}
): Promise<NotificationDTO | undefined> {
  const lock = `email:${email.idempotencyKey}`
  const send = () => sendOnce(container, email)
  const run = await runUnderLock(container, lock, EMAIL_LOCK, send).catch((error: unknown) => {
    // The provider logs why SES didn't take it (modules/email/sender.ts).
    if (lastTry) captureError(error, { label: "email_not_sent", ...namesOf(email) })
    throw error
  })
  if (run.held) throw new EmailUnderWay(namesOf(email))
  return run.answer
}

/**
 * An email this run left alone, since another held its lock past the wait: one that is sending it,
 * and reports its own failure, or one that died sending it in the last 30 seconds. The email hasn't
 * failed, so Sentry hears nothing. It throws all the same, so the event bus tries again.
 */
class EmailUnderWay extends Error {
  constructor(names: Readonly<Record<string, string>>) {
    const facts = Object.entries(names).map(([name, value]) => `${name}=${value}`)
    super(["email under way in another run", ...facts].join(" "))
    this.name = "EmailUnderWay"
  }
}

/**
 * Whether what a send threw says only that another run has the email in hand. An order's two emails
 * throw one error for both (lib/order-notifications.ts): true when it holds for each of them.
 */
export function isEmailUnderWay(error: unknown): boolean {
  if (error instanceof AggregateError) return error.errors.every(isEmailUnderWay)
  return error instanceof EmailUnderWay
}

/**
 * Medusa's Notification module as it runs. Its type leaves out that it finds a row by its key, and
 * that it updates one (Medusa 2.23.1).
 */
type NotificationRows = Omit<INotificationModuleService, "listNotifications"> &
  Readonly<{
    listNotifications: (
      filters: { idempotency_key: string | string[] },
      config?: { select: string[] }
    ) => Promise<(NotificationDTO & EmailRow)[]>
    updateNotifications: (row: { id: string; status: "failure" }) => Promise<unknown>
  }>

/** How an email went: Medusa's row for its key. */
export type EmailRow = Readonly<{
  idempotency_key: string
  status: NotificationDTO["status"]
}>

/** How the emails of these keys went. One that nothing began to send has no row. */
export async function readEmailRows(
  container: MedusaContainer,
  keys: string[]
): Promise<EmailRow[]> {
  const notifications = container.resolve(Modules.NOTIFICATION) as unknown as NotificationRows
  return notifications.listNotifications(
    { idempotency_key: keys },
    { select: ["id", "idempotency_key", "status"] }
  )
}

/**
 * Hands an email to Medusa, which sends nothing for a key whose row says `success`. It skips a
 * `pending` row as well. Under the email's lock no other run is sending it, so that row is of a run
 * that died: it is marked as failed, and Medusa sends it again on its own row.
 */
async function sendOnce<Name extends EmailTemplateName>(
  container: MedusaContainer,
  { to, template, data, idempotencyKey, resource }: TransactionalEmail<Name>
): Promise<NotificationDTO | undefined> {
  const notifications = container.resolve(Modules.NOTIFICATION) as unknown as NotificationRows
  const [row] = await notifications.listNotifications({ idempotency_key: idempotencyKey })
  if (row?.status === "pending") {
    await notifications.updateNotifications({ id: row.id, status: "failure" })
  }
  return notifications.createNotifications({
    to,
    channel: "email",
    template,
    data,
    idempotency_key: idempotencyKey,
    resource_type: resource.type,
    resource_id: resource.id,
  })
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
