import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { z } from "@medusajs/framework/zod"

import { config } from "../config/env"
import { PhotographUrl, type OrderEmailData } from "../modules/email/templates/order-data"
import { readOrderRecord, type OrderRecord } from "./order-view"
import { sendTransactionalEmail } from "./send-email"

// The emails of a new order (ADR 0139): the shopper's confirmation and the operator's alert, each
// once under its key, so an event that comes twice sends each once. None goes for an order whose
// `no_notification` switch is on. The confirmation goes to the email of the account that placed the
// order, which Register confirmed with a code, and greets the account's first name: never the
// order's own email, since Medusa lets a signed-in shopper set a cart's email to anyone's (as ADR
// 0138's refund email). Its pill opens the order on the account's page until the order's signed
// link (slice 68). The alert goes to ORDER_ALERT_EMAIL and links to the order in Admin. The two are
// sent apart, so one that fails never holds back the other. Once both have been tried a failure
// throws, and when both failed one error names the two, so Medusa's log shows each.

/** Sends the confirmation and the alert of an order. An order that has gone sends nothing. */
export async function notifyOrderPlaced(
  container: MedusaContainer,
  orderId: string
): Promise<void> {
  if (config.phase !== "run") throw new Error("no storefront URL in the build phase")
  const settings = config
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const order = await readOrderRecord(container, orderId)
  if (!order) {
    logger.warn(`order emails skipped: order not found order_id=${orderId}`)
    return
  }
  if (order.no_notification) return
  const data = emailData(order)
  const resource = { type: "order", id: order.id }

  const confirmation = async () => {
    if (!order.account) {
      logger.warn(`order confirmation skipped: no account on the order order_id=${order.id}`)
      return
    }
    await sendTransactionalEmail(container, {
      template: "order-confirmed",
      to: order.account.email,
      data: {
        ...data,
        first_name: order.account.first_name,
        order_url: new URL(`/account/orders/${order.id}`, settings.storefrontUrl).href,
      },
      idempotencyKey: `order-confirmed:${order.id}`,
      resource,
    })
  }
  const alert = async () => {
    if (!settings.orderAlertEmail) {
      logger.warn(`order alert skipped: ORDER_ALERT_EMAIL is not set order_id=${order.id}`)
      return
    }
    await sendTransactionalEmail(container, {
      template: "owner-new-order",
      to: settings.orderAlertEmail,
      data: { ...data, admin_url: adminPageUrl(settings.adminUrl, `/orders/${order.id}`) },
      idempotencyKey: `owner-order:${order.id}`,
      resource,
    })
  }

  const failures = (await Promise.allSettled([confirmation(), alert()])).flatMap((result) =>
    result.status === "rejected" ? [result.reason as unknown] : []
  )
  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) {
    const reasons = failures.map((failure) =>
      failure instanceof Error ? failure.message : failure
    )
    throw new AggregateError(
      failures,
      `order emails failed order_id=${order.id}: ${reasons.join("; ")}`
    )
  }
}

/** A page of Admin from its address, which may end in a slash: "<ADMIN_URL>/orders/<order id>". */
function adminPageUrl(adminUrl: string, path: `/${string}`): string {
  return `${adminUrl.replace(/\/$/, "")}${path}`
}

/**
 * What both emails are written from: the order's view, each line with its photograph's address when
 * it is a web address, so an odd one drops the photograph and never stops the email, and the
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
