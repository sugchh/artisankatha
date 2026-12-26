import { RAZORPAY, toPaise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, RefundStatus } from "@medusajs/framework/utils"
import type { z } from "@medusajs/framework/zod"

import { config } from "../config/env"
import { UTR } from "../modules/cod/service"
import { PhotographUrl, type OrderEmailData } from "../modules/email/templates/order-data"
import { shipmentOf } from "../modules/logistics/shipping"
import { wayBackOf } from "../modules/logistics/tracking"
import { now } from "./clock"
import { emailKey } from "./email-keys"
import { orderEmailToken } from "./order-link"
import {
  paidForOrder,
  readOrderRecord,
  readOrderShipments,
  type OrderOfPayment,
  type OrderRecord,
} from "./order-view"
import { wentAfter } from "./refunds-owed"
import { composeEmail, sendTransactionalEmail, type TransactionalEmail } from "./send-email"
import type { Run } from "./tries"

// The emails of a new order (ADR 0139): the shopper's confirmation and the operator's alert, each
// once under its key, so an event that comes twice sends each once. None goes for an order whose
// `no_notification` switch is on. The confirmation goes to the email of the account that placed the
// order, which Register confirmed with a code, and greets the account's first name: never the
// order's own email, since Medusa lets a signed-in shopper set a cart's email to anyone's (as ADR
// 0138's refund email). Its pill is the order's signed link (ADR 0145), minted as the email goes,
// which opens the order without signing in for 7 days, so each new email brings a fresh one. The
// alert goes to ORDER_ALERT_EMAIL and links to the order in Admin. The two are sent apart, so one
// that fails never holds back the other. Once both have been tried a failure throws, and when both
// failed one error names the two, so Medusa's log shows each. The bus then tries the event again
// (ADR 0164), and the key of the one that went keeps it from going twice.
//
// The shipped email (ADR 0143) goes to the same account, greets it and links to the order as the
// confirmation does, once per fulfilment under `shipped:<fulfilment id>`, so a second Picked up or
// Shipped label, or a repeated event, sends none. None goes for a parcel that the courier is bringing
// back, as when it was tried late (ADR 0206).
//
// The cancelled email and the refund email (ADR 0144) go to the same account too: the cancelled
// email once per order under `cancelled:<order id>`, and the refund email once per refund under
// `refund:<refund id>`. Admin's Refund emits `payment.refunded` with the payment's id; Medusa's
// cancel raises no refund event of its own, and the refunds of the cancellation are the cancelled
// email's to tell. One that Razorpay didn't take then, and takes later, gets the refund email that the
// cancelled email promised (ADR 0191).
//
// The follow-up job calls the same functions for the one email it found owed (ADR 0168). Its rule
// leaves out an order that a function here would send nothing for (follow-ups.ts), so a check that
// changes here changes there too: the job would otherwise ask for that email at every run, and log a
// warning each time.

/** What a run of a function here may ask for: an event asks for every email, the job for one. */
export type EmailRun = Run &
  Readonly<{
    /** The key of the one email to send. The others are neither sent nor spoken of. */
    only?: string
    /** The order, when the caller knows it, so a failure to read the record names it too. */
    orderId?: string
  }>

/** Sends the confirmation and the alert of an order. An order that has gone sends nothing. */
export async function notifyOrderPlaced(
  container: MedusaContainer,
  orderId: string,
  run?: EmailRun
): Promise<void> {
  if (config.phase !== "run") throw new Error("no storefront URL in the build phase")
  const { storefrontUrl, adminUrl, orderAlertEmail } = config
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const resource = { type: "order", id: orderId }
  const wanted = (["order-confirmed", "owner-new-order"] as const).filter(
    (email) => !run?.only || run.only === emailKey(email, orderId)
  )
  const names = { template: wanted.join(), resource }

  type PlacedEmail = TransactionalEmail<"order-confirmed"> | TransactionalEmail<"owner-new-order">
  const emails = await composeEmail(container, run, names, async (): Promise<PlacedEmail[]> => {
    const order = await readOrderRecord(container, orderId)
    if (!order) {
      logger.warn(`order emails skipped: order not found order_id=${orderId}`)
      return []
    }
    if (order.no_notification) return []
    const data = emailData(order)
    const composed: PlacedEmail[] = []
    if (wanted.includes("order-confirmed")) {
      if (order.account) {
        composed.push({
          template: "order-confirmed",
          to: order.account.email,
          data: {
            ...data,
            first_name: order.account.first_name,
            order_url: orderLinkUrl(storefrontUrl, orderId),
          },
          idempotencyKey: emailKey("order-confirmed", orderId),
          resource,
        })
      } else {
        logger.warn(`order confirmation skipped: no account on the order order_id=${orderId}`)
      }
    }
    if (wanted.includes("owner-new-order")) {
      if (orderAlertEmail) {
        composed.push({
          template: "owner-new-order",
          to: orderAlertEmail,
          data: { ...data, admin_url: adminPageUrl(adminUrl, `/orders/${orderId}`) },
          idempotencyKey: emailKey("owner-new-order", orderId),
          resource,
        })
      } else {
        logger.warn(`order alert skipped: ORDER_ALERT_EMAIL is not set order_id=${orderId}`)
      }
    }
    return composed
  })

  const sends = emails.map((email) => sendTransactionalEmail(container, email, run))
  const failures = (await Promise.allSettled(sends)).flatMap((result) =>
    result.status === "rejected" ? [result.reason as unknown] : []
  )
  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) {
    const reasons = failures.map((failure) =>
      failure instanceof Error ? failure.message : failure
    )
    throw new AggregateError(
      failures,
      `order emails failed order_id=${orderId}: ${reasons.join("; ")}`
    )
  }
}

/** Sends the shipped email of a fulfilment, with the courier's tracking page from its label. */
export async function notifyOrderShipped(
  container: MedusaContainer,
  fulfillmentId: string,
  run?: EmailRun
): Promise<void> {
  if (config.phase !== "run") throw new Error("no storefront URL in the build phase")
  const { storefrontUrl } = config
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const resource = { type: "fulfillment", id: fulfillmentId }
  const names = { template: "order-shipped", resource, orderId: run?.orderId }

  type ShippedEmail = TransactionalEmail<"order-shipped">
  const email = await composeEmail(
    container,
    run,
    names,
    async (foundOrder): Promise<ShippedEmail | null> => {
      const { data: fulfilments } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "fulfillment",
        fields: [
          ...["id", "delivered_at", "data", "order.id"],
          ...["labels.tracking_number", "labels.tracking_url"],
        ],
        filters: { id: fulfillmentId },
      })
      const fulfilment = fulfilments[0]
      const label = fulfilment?.labels?.[0]
      const orderId = fulfilment?.order?.id
      if (orderId) foundOrder(orderId)
      const order = orderId ? await readOrderRecord(container, orderId) : null
      if (!fulfilment || !order || !label?.tracking_number || !label.tracking_url) {
        logger.warn(
          `shipped email skipped: no order or tracking label fulfillment_id=${fulfillmentId}`
        )
        return null
      }
      if (order.no_notification) return null
      if (!order.account) {
        logger.warn(
          `shipped email skipped: no account on the order order_id=${order.id} fulfillment_id=${fulfillmentId}`
        )
        return null
      }
      const shipment = shipmentOf(await readOrderShipments(container, [order.id]), fulfilment)
      if (shipment && wayBackOf(shipment, fulfilment)) return null
      return {
        template: "order-shipped",
        to: order.account.email,
        data: {
          ...emailData(order),
          first_name: order.account.first_name,
          awb: label.tracking_number,
          tracking_url: label.tracking_url,
          order_url: orderLinkUrl(storefrontUrl, order.id),
        },
        idempotencyKey: emailKey("order-shipped", fulfillmentId),
        resource,
        orderId: order.id,
      }
    }
  )
  if (email) await sendTransactionalEmail(container, email, run)
}

/** Sends the cancelled email of an order, with what its refunds give back, and what had gone before. */
export async function notifyOrderCancelled(
  container: MedusaContainer,
  orderId: string,
  run?: Run
): Promise<void> {
  if (config.phase !== "run") throw new Error("no storefront URL in the build phase")
  const { storefrontUrl } = config
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const resource = { type: "order", id: orderId }
  const names = { template: "order-cancelled", resource }

  type CancelledEmail = TransactionalEmail<"order-cancelled">
  const email = await composeEmail(
    container,
    run,
    names,
    async (): Promise<CancelledEmail | null> => {
      const order = await readOrderRecord(container, orderId)
      if (!order) {
        logger.warn(`cancelled email skipped: order not found order_id=${orderId}`)
        return null
      }
      if (order.no_notification) return null
      if (order.view.stage !== "cancelled") {
        logger.warn(`cancelled email skipped: order not cancelled order_id=${orderId}`)
        return null
      }
      if (!order.account) {
        logger.warn(`cancelled email skipped: no account on the order order_id=${orderId}`)
        return null
      }
      return {
        template: "order-cancelled",
        to: order.account.email,
        data: {
          ...emailData(order),
          first_name: order.account.first_name,
          refund_paise: order.refund_paise,
          ...(order.view.refund_earlier_paise && {
            earlier_paise: order.view.refund_earlier_paise,
          }),
          ...(order.view.refund_owed_paise && { owed_paise: order.view.refund_owed_paise }),
          ...(order.view.refund_by_upi_paise !== undefined && {
            by_upi_paise: order.view.refund_by_upi_paise,
          }),
          order_url: orderLinkUrl(storefrontUrl, orderId),
        },
        idempotencyKey: emailKey("order-cancelled", orderId),
        resource,
      }
    }
  )
  if (email) await sendTransactionalEmail(container, email, run)
}

/** A payment as the refund email reads it: its data, its refunds, and the order it was paid for. */
type RefundedPayment = Readonly<{
  provider_id?: string | null
  data?: unknown
  refunds?: readonly (Readonly<{
    id: string
    amount: unknown
    note?: string | null
    status: string
    created_at?: Date | string
    updated_at?: Date | string
  }> | null)[]
  payment_collection?: Readonly<{
    order?: (Readonly<{ id: string; canceled_at?: Date | string | null }> & OrderOfPayment) | null
  }> | null
}>

/**
 * Sends the refund email for each refund of a payment that has succeeded: Medusa writes a refund
 * pending before its provider answers. One that the operator sent by UPI names the UTR its note
 * records: a cash order's, and the part of an order paid online that was marked as paid. Of a cancelled
 * order's refunds, only those that went after the cancellation: the cancelled email tells of the rest.
 */
export async function notifyRefunds(
  container: MedusaContainer,
  paymentId: string,
  run?: EmailRun
): Promise<void> {
  if (config.phase !== "run") throw new Error("no storefront URL in the build phase")
  const { storefrontUrl } = config
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  // The refunds aren't known before the payment is read, so the payment names a failure to read it.
  const resource = { type: "payment", id: paymentId }
  const names = { template: "refund-initiated", resource, orderId: run?.orderId }

  type RefundEmail = TransactionalEmail<"refund-initiated">
  const emails = await composeEmail(
    container,
    run,
    names,
    async (foundOrder): Promise<RefundEmail[]> => {
      const { data: payments } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "payment",
        fields: [
          "provider_id",
          "data",
          "refunds.id",
          "refunds.amount",
          "refunds.note",
          "refunds.status",
          "refunds.created_at",
          "refunds.updated_at",
          "payment_collection.order.id",
          "payment_collection.order.canceled_at",
          "payment_collection.order.created_at",
          "payment_collection.order.metadata",
        ],
        filters: { id: paymentId },
      })
      const payment = payments[0] as RefundedPayment | undefined
      const paid = payment?.payment_collection?.order
      const orderId = paid?.id
      if (orderId) foundOrder(orderId)
      const order = orderId ? await readOrderRecord(container, orderId) : null
      if (!payment || !paid || !order) {
        logger.warn(`refund email skipped: no order for the payment payment_id=${paymentId}`)
        return []
      }
      if (order.no_notification) return []
      if (!order.account) {
        logger.warn(
          `refund email skipped: no account on the order order_id=${order.id} payment_id=${paymentId}`
        )
        return []
      }
      // The refund of a payment whose order was never made is none of this one's.
      if (!paidForOrder(payment, paid)) return []
      const { account, view } = order
      const byRazorpay = payment.provider_id === RAZORPAY
      return (payment.refunds ?? []).flatMap((refund) => {
        if (refund?.status !== RefundStatus.SUCCEEDED) return []
        if (view.stage === "cancelled" && !wentAfter(refund, paid.canceled_at)) return []
        const idempotencyKey = emailKey("refund-initiated", refund.id)
        if (run?.only && run.only !== idempotencyKey) return []
        // What isn't Razorpay's to send back the operator sent by UPI, and the note is the UTR.
        const utr = byRazorpay ? null : refund.note?.trim() || null
        const byUpi = view.payment_method === "cod" || (utr !== null && UTR.test(utr))
        return [
          {
            template: "refund-initiated",
            to: account.email,
            data: {
              display_id: view.display_id,
              first_name: account.first_name,
              amount_paise: toPaise(Number(refund.amount)),
              payment_method: byUpi ? "cod" : view.payment_method,
              utr: byUpi ? utr : null,
              order_url: orderLinkUrl(storefrontUrl, order.id),
            },
            idempotencyKey,
            resource: { type: "refund", id: refund.id },
            orderId: order.id,
          } as const,
        ]
      })
    }
  )
  for (const email of emails) await sendTransactionalEmail(container, email, run)
}

/**
 * The order's signed link that every email to the shopper carries (ADR 0145), with a token minted
 * now that opens the order for 7 days: "<STOREFRONT_URL>/order/<token>".
 */
function orderLinkUrl(storefrontUrl: string, orderId: string): string {
  return new URL(`/order/${orderEmailToken(orderId, now())}`, storefrontUrl).href
}

/** A page of Admin from its address, which may end in a slash: "<ADMIN_URL>/orders/<order id>". */
function adminPageUrl(adminUrl: string, path: `/${string}`): string {
  return `${adminUrl.replace(/\/$/, "")}${path}`
}

/**
 * What the order emails are written from: the order's view, each line with its photograph's address
 * when it is a web address, so an odd one drops the photograph and never stops the email, and the
 * shopper's email, the account's, or the order's own for an order with no account.
 */
function emailData({ view, account }: OrderRecord): z.input<typeof OrderEmailData> {
  return {
    display_id: view.display_id,
    email: account?.email ?? view.email,
    items: view.items.map((item) => ({
      title: item.title,
      option: item.option,
      quantity: item.quantity,
      total_paise: item.total_paise,
      image_url: PhotographUrl.safeParse(item.image?.url).data ?? null,
      made_to_order: item.made_to_order,
      included: item.included,
    })),
    address: view.address,
    payment_method: view.payment_method,
    totals: view.totals,
    promise: view.promise
      ? {
          dispatch_by: view.promise.dispatch_by,
          window_start: view.promise.window_start,
          window_end: view.promise.window_end,
        }
      : null,
  }
}
