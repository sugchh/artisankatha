import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import * as Sentry from "@sentry/node"

import { config } from "../../config/env"
import { CHECKOUT_MODULE } from "../../modules/checkout"
import { CHECKOUT_EVENTS } from "../../modules/checkout/attempt"
import paymentNotifications, {
  config as subscriberConfig,
} from "../../subscribers/payment-notifications"
import { notifyLateRefund } from "../payment-notifications"

// The store's own cases (ADR 0138): the email a refunded payment sends, and the subscriber that
// sends it on the refund's event, against a stand-in container that holds the attempt, its cart,
// the cart's customer, and Medusa's Notification module, which records each notification it is
// asked for. The email goes to the account's own email, never the cart's, which a signed-in
// shopper can set to any address. The send itself, its key keeping it to one, and the email
// reaching the fake SES are proved by integration-tests/http/reconcile.spec.ts.

const ATTEMPT_ID = "pa_01REFUND"

const ATTEMPT = {
  id: ATTEMPT_ID,
  cart_id: "cart_01REFUND",
  amount_paise: 134_900,
  last_error: "attempt_superseded",
  hold_lines: {
    lines: [
      { inventory_item_id: "iitem_stole", quantity: 1 },
      { inventory_item_id: "iitem_diary", quantity: 2 },
    ],
  },
}

/** The cart's email is the shopper's to change; its customer is the one the attempt's start read. */
type Cart = Readonly<{ email: string | null; customer_id: string | null }>

type Customer = Readonly<{
  id: string
  email: string
  first_name: string | null
  has_account: boolean
}>

const CUSTOMER: Customer = {
  id: "cus_01ASHA",
  email: "asha@example.com",
  first_name: "Asha",
  has_account: true,
}

const CART: Cart = { email: "asha@example.com", customer_id: CUSTOMER.id }

/**
 * A container with the attempt, its cart and the cart's customer, any of which may be gone (null),
 * where the attempt's read or the send may fail.
 */
function standIn({
  attempt = ATTEMPT as Record<string, unknown> | null,
  cart = CART as Cart | null,
  customer = CUSTOMER as Customer | null,
  failing = "nothing" as "nothing" | "the read" | "the send",
} = {}) {
  const notifications: unknown[] = []
  const warnings: string[] = []
  const errors: string[] = []
  type Filters = { id: string; has_account?: boolean }
  const rows: Record<string, (filters: Filters) => unknown[]> = {
    cart: (filters) => (cart && filters.id === ATTEMPT.cart_id ? [cart] : []),
    customer: (filters) =>
      customer &&
      filters.id === customer.id &&
      (filters.has_account === undefined || filters.has_account === customer.has_account)
        ? [customer]
        : [],
  }
  const services: Record<string, unknown> = {
    [CHECKOUT_MODULE]: {
      listPaymentAttempts: async (filters: { id: string }) => {
        if (failing === "the read") throw new Error("Connection terminated unexpectedly")
        return attempt && filters.id === attempt.id ? [attempt] : []
      },
    },
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters }: { entity: string; filters: Filters }) => ({
        data: rows[entity]?.(filters) ?? [],
      }),
    },
    // No other run holds the email's lock, and it has no row yet.
    [Modules.LOCKING]: { execute: (_key: string, job: () => Promise<unknown>) => job() },
    [Modules.NOTIFICATION]: {
      listNotifications: async () => [],
      createNotifications: async (notification: unknown) => {
        if (failing === "the send") throw new Error("send_failed")
        notifications.push(notification)
        return { id: "noti_01REFUND" }
      },
    },
    [ContainerRegistrationKeys.LOGGER]: {
      warn: (line: string) => void warnings.push(line),
      error: (line: string) => void errors.push(line),
    },
  }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer
  return { container, notifications, warnings, errors }
}

const bagUrl = () => {
  if (config.phase !== "run") throw new Error("the unit tests run with the run phase's settings")
  return new URL("/bag", config.storefrontUrl).href
}

describe("notifyLateRefund", () => {
  it("tells a shopper whose bag changed while they paid, once under the attempt's key, with the bag's link", async () => {
    const { container, notifications, warnings } = standIn()

    await notifyLateRefund(container, ATTEMPT_ID)

    expect(notifications).toEqual([
      {
        to: "asha@example.com",
        channel: "email",
        template: "payment-refunded-unavailable",
        data: {
          first_name: "Asha",
          amount_paise: 134_900,
          pieces: 3,
          reason: "bag_changed",
          bag_url: bagUrl(),
        },
        idempotency_key: `payment-refunded-unavailable:${ATTEMPT_ID}`,
        resource_type: "payment_attempt",
        resource_id: ATTEMPT_ID,
      },
    ])
    expect(warnings).toEqual([])
  })

  it.each(["temporarily_reserved", "insufficient_inventory", "attempt_expired"])(
    "tells a shopper whose pieces had gone, when the refund's reason is %s",
    async (reason) => {
      const { container, notifications } = standIn({ attempt: { ...ATTEMPT, last_error: reason } })

      await notifyLateRefund(container, ATTEMPT_ID)

      expect(notifications).toEqual([
        expect.objectContaining({ data: expect.objectContaining({ reason: "unavailable" }) }),
      ])
    }
  )

  // ADR 0190.
  it("tells a shopper whose order the store couldn't make, and gives no link to a bag that became an order", async () => {
    const { container, notifications } = standIn({
      attempt: { ...ATTEMPT, last_error: "order_not_made" },
      cart: { ...CART, completed_at: "2026-10-05T04:40:00.000Z" } as Cart,
    })

    await notifyLateRefund(container, ATTEMPT_ID)

    expect(notifications).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({ reason: "order_not_made", bag_url: null }),
      }),
    ])
  })

  it("sends to the account's own email, never to an email the shopper set on the cart", async () => {
    const { container, notifications } = standIn({
      cart: { ...CART, email: "someone-else@example.com" },
    })

    await notifyLateRefund(container, ATTEMPT_ID)

    expect(notifications).toEqual([
      expect.objectContaining({
        to: "asha@example.com",
        data: expect.objectContaining({ first_name: "Asha" }),
      }),
    ])
    expect(JSON.stringify(notifications)).not.toContain("someone-else")
  })

  it("speaks of one piece when the attempt held no stock, and writes to an account with no name plainly", async () => {
    const { container, notifications } = standIn({
      attempt: { ...ATTEMPT, hold_lines: { lines: [] } },
      customer: { ...CUSTOMER, first_name: null },
    })

    await notifyLateRefund(container, ATTEMPT_ID)

    expect(notifications).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({ first_name: "", pieces: 1 }),
      }),
    ])
  })

  it.each([
    ["an attempt that has gone", { attempt: null }, "attempt not found"],
    ["a cart that has gone", { cart: null }, "no account on the cart"],
    ["a cart with no customer", { cart: { ...CART, customer_id: null } }, "no account on the cart"],
    ["a customer that has gone", { customer: null }, "no account on the cart"],
    [
      "a guest's customer record, which no sign-in verified",
      { customer: { ...CUSTOMER, has_account: false } },
      "no account on the cart",
    ],
  ])("sends nothing for %s, and says so with the attempt's id", async (_case, given, why) => {
    const { container, notifications, warnings } = standIn(given)

    await notifyLateRefund(container, ATTEMPT_ID)

    expect(notifications).toEqual([])
    expect(warnings).toEqual([`refund email skipped: ${why} attempt_id=${ATTEMPT_ID}`])
  })
})

describe("the payment notifications subscriber", () => {
  it("sends the refund email for the attempt the refund's event names", async () => {
    const { container, notifications } = standIn()

    expect(subscriberConfig.event).toBe(CHECKOUT_EVENTS.refunded_unavailable)
    await paymentNotifications({
      event: { name: CHECKOUT_EVENTS.refunded_unavailable, data: { id: ATTEMPT_ID } },
      container,
      pluginOptions: {},
    })

    expect(notifications).toEqual([
      expect.objectContaining({ idempotency_key: `payment-refunded-unavailable:${ATTEMPT_ID}` }),
    ])
  })
})

// An email that fails is the bus's to try again (ADR 0164), so Sentry hears of the event's last try
// alone: the run that starts 127 minutes after the event, or later. Sentry's client keeps each event.
describe("a refund email that fails", () => {
  const reported: Sentry.ErrorEvent[] = []

  beforeAll(() => {
    Sentry.initWithoutDefaultIntegrations({
      dsn: "https://public@sentry.invalid/1",
      transport: (options) => Sentry.createTransport(options, async () => ({})),
      beforeSend: (event) => (reported.push(event), null),
    })
  })

  afterAll(async () => {
    await Sentry.close()
  })

  /** Runs the subscriber this many minutes after its event: its error lines, and what Sentry got. */
  async function runAfter(minutes: number, failing: "the read" | "the send") {
    const { container, errors } = standIn({ failing })
    const metadata = { published_at: new Date(Date.now() - minutes * 60_000) }
    const event = { name: CHECKOUT_EVENTS.refunded_unavailable, data: { id: ATTEMPT_ID }, metadata }
    await expect(paymentNotifications({ event, container, pluginOptions: {} })).rejects.toThrow()
    await Sentry.flush(2_000)
    return { errors, tags: reported.splice(0).map(({ tags }) => tags) }
  }

  const TAGS = {
    label: "email_not_sent",
    template: "payment-refunded-unavailable",
    payment_attempt: ATTEMPT_ID,
  }
  const LINE = `email_not_sent template=payment-refunded-unavailable payment_attempt=${ATTEMPT_ID} cause=Error`

  it.each(["the send", "the read"] as const)(
    "logs a failure of %s on each try with its attempt, and reports it once on the event's last",
    async (failing) => {
      expect(await runAfter(126, failing)).toEqual({ errors: [LINE], tags: [] })
      expect(await runAfter(127, failing)).toEqual({ errors: [LINE], tags: [TAGS] })
    }
  )
})
