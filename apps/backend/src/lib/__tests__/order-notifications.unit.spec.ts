import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import * as Sentry from "@sentry/node"

import { config } from "../../config/env"
import { INVOICING_MODULE } from "../../modules/invoicing"
import orderNotifications, {
  config as subscriberConfig,
} from "../../subscribers/order-notifications"
import cancelledSubscriber, { config as cancelledConfig } from "../../subscribers/order-cancelled"
import shippedSubscriber, { config as shippedConfig } from "../../subscribers/order-shipped"
import refundSubscriber, { config as refundConfig } from "../../subscribers/refund-initiated"
import { overrideClock } from "../clock"
import { orderEmailToken, verifyOrderToken } from "../order-link"
import {
  notifyOrderCancelled,
  notifyOrderPlaced,
  notifyOrderShipped,
  notifyRefunds,
} from "../order-notifications"
import { isUnderWay as isEmailUnderWay } from "../locks"

// The store's own cases (ADR 0139, ADR 0143, ADR 0144): the two emails of a new order, the shipped
// email of a fulfilment, the cancelled email of an order, the refund email of each refund of its
// payment, and the subscribers that send them on `order.placed`, `shipment.created`,
// `order.canceled` and `payment.refunded`, against a stand-in container whose Query holds the order
// with its customer, the fulfilment with its label and the payment with its refunds, and Medusa's
// Notification module, which records each notification it is asked for. The shopper's emails go
// to the account's own email, never the order's, which a signed-in shopper can set to any address,
// and link to the order's signed link (ADR 0145), whose token is minted as the email goes, so the
// store's clock stands still in each case; the alert goes to ORDER_ALERT_EMAIL, which the tests'
// setup sets, and links to the order in Admin. The sends themselves, their keys
// keeping each to one, and the emails reaching the fake SES are proved by
// integration-tests/http/checkout-confirm.spec.ts, courier.spec.ts and credit-note.spec.ts.

const ORDER_ID = "order_01EMAILS"
const FULFILMENT_ID = "ful_01SHIPPED"
const PAYMENT_ID = "pay_01REFUND"
const AWB = "700305931972"
const TRACKING_PAGE = `https://shiprocket.co/tracking/${AWB}`

type Customer = Readonly<{ email: string; first_name: string | null; has_account: boolean }>

const ACCOUNT: Customer = { email: "asha@example.com", first_name: "Asha", has_account: true }

/** The order as the order view's read answers it, paid online, with its customer. */
function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    display_id: 1042,
    email: "asha@example.com",
    created_at: "2026-10-03T06:00:00.000Z",
    status: "pending",
    metadata: {
      v: 1,
      attempt_id: "pa_01EMAILS",
      promise: {
        dispatch_by: "2026-10-05",
        window_start: "2026-10-07",
        window_end: "2026-10-11",
        computed_at: "2026-10-03T05:59:00.000Z",
      },
    },
    original_item_total: 1499,
    shipping_total: 99,
    total: 1598,
    items: [
      {
        title: "Default",
        product_title: "Kantha stole, indigo",
        product_handle: "kantha-stole-indigo",
        quantity: 1,
        unit_price: 1499,
        total: 1499,
        thumbnail: "https://media.example/stole.webp",
      },
    ],
    shipping_address: {
      first_name: "Asha",
      last_name: "Sen",
      address_1: "12 Lake Road",
      address_2: "Southern Avenue",
      city: "Kolkata",
      province: "in-wb",
      postal_code: "700029",
      phone: "+919876543210",
      metadata: { landmark: "Opposite the lake" },
    },
    payment_collections: [
      { payments: [{ provider_id: "pp_razorpay_razorpay", amount: 1598, refunds: [] }] },
    ],
    fulfillments: [],
    no_notification: false,
    customer: ACCOUNT,
    ...overrides,
  }
}

/** What both emails carry of the order above. */
const ORDER_DATA = {
  display_id: 1042,
  email: "asha@example.com",
  items: [
    {
      title: "Kantha stole, indigo",
      option: null,
      quantity: 1,
      total_paise: 149_900,
      image_url: "https://media.example/stole.webp",
      made_to_order: false,
      included: [],
    },
  ],
  address: {
    first_name: "Asha",
    last_name: "Sen",
    address_1: "12 Lake Road",
    address_2: "Southern Avenue",
    landmark: "Opposite the lake",
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
    phone: "+919876543210",
  },
  payment_method: "razorpay",
  totals: {
    subtotal_paise: 149_900,
    discount_paise: 0,
    delivery_paise: 9_900,
    total_paise: 159_800,
  },
  promise: { dispatch_by: "2026-10-05", window_start: "2026-10-07", window_end: "2026-10-11" },
}

/** The order's fulfilment as Query reads it, with its order and the label Create shipment gave it. */
function fulfilmentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: FULFILMENT_ID,
    order: { id: ORDER_ID },
    labels: [{ tracking_number: AWB, tracking_url: TRACKING_PAGE }],
    ...overrides,
  }
}

/** A refund of the order's payment as Query reads it: Admin's refund, its note and its status. */
type Refund = Readonly<{ id: string; amount: number; note: string | null; status: string }>

const REFUND: Refund = { id: "ref_01ONLINE", amount: 450, note: null, status: "succeeded" }

/** The order's payment as Query reads it, with its refunds and the order it was paid for. */
function paymentRow(refunds: readonly Refund[] = [REFUND]) {
  return { id: PAYMENT_ID, refunds, payment_collection: { order: { id: ORDER_ID } } }
}

/**
 * A container with the order, its fulfilment and its payment, any of which may be gone (null), a
 * Notification module that may fail templates, a Query that may fail to read an entity, and the
 * emails, by their keys, that another run is sending. No email has a row yet.
 */
function standIn({
  order = orderRow() as Record<string, unknown> | null,
  fulfilment = fulfilmentRow() as Record<string, unknown> | null,
  payment = paymentRow() as Record<string, unknown> | null,
  failing = [] as string[],
  unreadable = "",
  underWay = [] as string[],
} = {}) {
  const notifications: Record<string, unknown>[] = []
  const warnings: string[] = []
  const errors: string[] = []
  const rows: Record<string, Record<string, unknown> | null> = {
    order,
    fulfillment: fulfilment,
    payment,
  }
  const services: Record<string, unknown> = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters }: { entity: string; filters: { id?: string } }) => {
        if (entity === unreadable) throw new Error("Connection terminated unexpectedly")
        const row = rows[entity]
        return { data: row && filters.id === row.id ? [row] : [] }
      },
    },
    // No order here has an invoice.
    [INVOICING_MODULE]: { listTaxDocuments: async () => [] },
    [Modules.LOCKING]: {
      execute: async (lock: string, job: () => Promise<unknown>) => {
        if (!underWay.some((key) => lock.endsWith(key))) return job()
        throw new MedusaError(MedusaError.Types.CONFLICT, "Timed-out acquiring lock.")
      },
    },
    [Modules.NOTIFICATION]: {
      listNotifications: async () => [],
      createNotifications: async (notification: Record<string, unknown>) => {
        if (failing.includes(String(notification.template))) {
          throw new Error(`send_failed template=${String(notification.template)}`)
        }
        notifications.push(notification)
        return { id: `noti_${notifications.length}` }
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

const settings = () => {
  if (config.phase !== "run") throw new Error("the unit tests run with the run phase's settings")
  return config
}

/** The instant the store's clock shows while a case sends its emails. */
const SENT_AT = new Date("2026-10-03T06:05:00.000Z")
const DAY_MS = 24 * 3_600_000

let putClockBack = () => {}
beforeEach(() => {
  putClockBack = overrideClock(() => SENT_AT)
})
afterEach(() => putClockBack())

/** The order's signed link, as an email sent at SENT_AT carries it. */
const orderLink = () =>
  new URL(`/order/${orderEmailToken(ORDER_ID, SENT_AT)}`, settings().storefrontUrl).href

/** The shopper's confirmation of the order above, as the Notification module is asked for it. */
const confirmation = (to = "asha@example.com", first_name = "Asha") => ({
  to,
  channel: "email",
  template: "order-confirmed",
  data: {
    ...ORDER_DATA,
    email: to,
    first_name,
    order_url: orderLink(),
  },
  idempotency_key: `order-confirmed:${ORDER_ID}`,
  resource_type: "order",
  resource_id: ORDER_ID,
})

/** The operator's alert of the order above. */
const alert = (email = "asha@example.com") => ({
  to: settings().orderAlertEmail,
  channel: "email",
  template: "owner-new-order",
  data: { ...ORDER_DATA, email, admin_url: `${settings().adminUrl}/orders/${ORDER_ID}` },
  idempotency_key: `owner-order:${ORDER_ID}`,
  resource_type: "order",
  resource_id: ORDER_ID,
})

describe("notifyOrderPlaced", () => {
  it("sends the account its confirmation, with the order's signed link, and the operator the alert, with the order in Admin, each under its key", async () => {
    const { container, notifications, warnings } = standIn()

    await notifyOrderPlaced(container, ORDER_ID)

    expect(settings().orderAlertEmail).toBe("new-orders@artisankatha.test")
    expect(notifications).toEqual([confirmation(), alert()])
    expect(warnings).toEqual([])
  })

  it("writes to the account's own email and greets its first name, whatever the order's email and the delivery address say", async () => {
    const { container, notifications } = standIn({
      order: orderRow({
        email: "someone-else@example.com",
        customer: { email: "priya@example.com", first_name: "Priya", has_account: true },
      }),
    })

    await notifyOrderPlaced(container, ORDER_ID)

    expect(notifications).toEqual([
      confirmation("priya@example.com", "Priya"),
      alert("priya@example.com"),
    ])
  })

  it("greets an account with no first name with none", async () => {
    const { container, notifications } = standIn({
      order: orderRow({ customer: { ...ACCOUNT, first_name: null } }),
    })

    await notifyOrderPlaced(container, ORDER_ID)

    expect(notifications[0]).toEqual(confirmation("asha@example.com", ""))
  })

  it("sends an order no account placed its alert alone, naming the order's email, and says why in a warning", async () => {
    for (const customer of [null, { ...ACCOUNT, has_account: false }]) {
      const { container, notifications, warnings } = standIn({ order: orderRow({ customer }) })

      await notifyOrderPlaced(container, ORDER_ID)

      expect(notifications).toEqual([alert()])
      expect(warnings).toEqual([
        `order confirmation skipped: no account on the order order_id=${ORDER_ID}`,
      ])
    }
  })

  it("sends nothing for an order with notifications off, and only a warning for an order that has gone", async () => {
    const quiet = standIn({ order: orderRow({ no_notification: true }) })
    await notifyOrderPlaced(quiet.container, ORDER_ID)
    expect(quiet.notifications).toEqual([])
    expect(quiet.warnings).toEqual([])

    const gone = standIn({ order: null })
    await notifyOrderPlaced(gone.container, ORDER_ID)
    expect(gone.notifications).toEqual([])
    expect(gone.warnings).toEqual([`order emails skipped: order not found order_id=${ORDER_ID}`])
  })

  it("still sends the alert when the confirmation fails, then throws the failure", async () => {
    const { container, notifications } = standIn({ failing: ["order-confirmed"] })

    await expect(notifyOrderPlaced(container, ORDER_ID)).rejects.toThrow(
      "send_failed template=order-confirmed"
    )
    expect(notifications).toEqual([alert()])
  })

  it("throws one error naming both failures when both sends fail", async () => {
    const { container } = standIn({ failing: ["order-confirmed", "owner-new-order"] })

    const failure = await notifyOrderPlaced(container, ORDER_ID).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(AggregateError)
    expect((failure as AggregateError).errors).toHaveLength(2)
    expect((failure as Error).message).toBe(
      `order emails failed order_id=${ORDER_ID}: send_failed template=order-confirmed; send_failed template=owner-new-order`
    )
  })

  // The store's own (ADR 0164).
  it("says that an email is under way when another run sends the one that didn't go, and not when one failed", async () => {
    const confirmed = `order-confirmed:${ORDER_ID}`
    for (const { onlyUnderWay, ...scene } of [
      { underWay: [confirmed], onlyUnderWay: true },
      { underWay: [confirmed], failing: ["owner-new-order"], onlyUnderWay: false },
      { failing: ["order-confirmed", "owner-new-order"], onlyUnderWay: false },
    ]) {
      const { container } = standIn(scene)

      const answer = await notifyOrderPlaced(container, ORDER_ID).catch((error: unknown) => error)

      expect(answer).toBeInstanceOf(Error)
      expect(isEmailUnderWay(answer)).toBe(onlyUnderWay)
    }
  })

  it("drops a photograph whose address isn't a web address, so the email still goes", async () => {
    const [line] = orderRow().items
    for (const thumbnail of ["/static/stole.webp", "javascript:alert(1)", null]) {
      const { container, notifications } = standIn({
        order: orderRow({ items: [{ ...line, thumbnail }] }),
      })

      await notifyOrderPlaced(container, ORDER_ID)

      const [sent] = notifications as { data: { items: Record<string, unknown>[] } }[]
      expect(sent!.data.items[0]).toMatchObject({ image_url: null })
    }
  })

  it("sends no alert while ORDER_ALERT_EMAIL is unset, and says so in one warning naming it", async () => {
    const before = process.env.ORDER_ALERT_EMAIL
    delete process.env.ORDER_ALERT_EMAIL
    try {
      await jest.isolateModulesAsync(async () => {
        // A fresh copy reads the settings again, as the backend reads them at start, without
        // Medusa's loadEnv: it reads the developer's own .env, which may set the alert's address.
        jest.doMock("@medusajs/framework/utils", () => ({
          ...jest.requireActual("@medusajs/framework/utils"),
          loadEnv: () => undefined,
        }))
        const fresh = require("../order-notifications") as {
          notifyOrderPlaced: typeof notifyOrderPlaced
        }
        const { container, notifications, warnings } = standIn()

        await fresh.notifyOrderPlaced(container, ORDER_ID)

        expect(notifications.map(({ template }) => template)).toEqual(["order-confirmed"])
        expect(warnings).toEqual([
          `order alert skipped: ORDER_ALERT_EMAIL is not set order_id=${ORDER_ID}`,
        ])
      })
    } finally {
      process.env.ORDER_ALERT_EMAIL = before
    }
  })
})

/** The shopper's shipped email of the fulfilment above, as the Notification module is asked for it. */
const shippedEmail = (to = "asha@example.com", first_name = "Asha") => ({
  to,
  channel: "email",
  template: "order-shipped",
  data: {
    ...ORDER_DATA,
    email: to,
    first_name,
    awb: AWB,
    tracking_url: TRACKING_PAGE,
    order_url: orderLink(),
  },
  idempotency_key: `shipped:${FULFILMENT_ID}`,
  resource_type: "fulfillment",
  resource_id: FULFILMENT_ID,
})

describe("notifyOrderShipped", () => {
  it("sends the account the shipped email under the fulfilment's key, with the AWB, the courier's tracking page and the order's signed link", async () => {
    const { container, notifications, warnings } = standIn()

    await notifyOrderShipped(container, FULFILMENT_ID)

    expect(notifications).toEqual([shippedEmail()])
    expect(warnings).toEqual([])
  })

  it("writes to the account's own email and greets its first name, whatever the order's email says", async () => {
    const { container, notifications } = standIn({
      order: orderRow({
        email: "someone-else@example.com",
        customer: { email: "priya@example.com", first_name: "Priya", has_account: true },
      }),
    })

    await notifyOrderShipped(container, FULFILMENT_ID)

    expect(notifications).toEqual([shippedEmail("priya@example.com", "Priya")])
  })

  it("sends nothing for an order with notifications off", async () => {
    const { container, notifications, warnings } = standIn({
      order: orderRow({ no_notification: true }),
    })

    await notifyOrderShipped(container, FULFILMENT_ID)

    expect(notifications).toEqual([])
    expect(warnings).toEqual([])
  })

  it("sends nothing for a fulfilment with no order or no tracking label, and says so in a warning", async () => {
    const [label] = fulfilmentRow().labels
    for (const scene of [
      { fulfilment: null },
      { fulfilment: fulfilmentRow({ order: null }) },
      { order: null },
      { fulfilment: fulfilmentRow({ labels: [] }) },
      { fulfilment: fulfilmentRow({ labels: [{ ...label, tracking_number: null }] }) },
      { fulfilment: fulfilmentRow({ labels: [{ ...label, tracking_url: "" }] }) },
    ]) {
      const { container, notifications, warnings } = standIn(scene)

      await notifyOrderShipped(container, FULFILMENT_ID)

      expect(notifications).toEqual([])
      expect(warnings).toEqual([
        `shipped email skipped: no order or tracking label fulfillment_id=${FULFILMENT_ID}`,
      ])
    }
  })

  it("sends nothing for an order no account placed, and says so in a warning", async () => {
    for (const customer of [null, { ...ACCOUNT, has_account: false }]) {
      const { container, notifications, warnings } = standIn({ order: orderRow({ customer }) })

      await notifyOrderShipped(container, FULFILMENT_ID)

      expect(notifications).toEqual([])
      expect(warnings).toEqual([
        `shipped email skipped: no account on the order order_id=${ORDER_ID} fulfillment_id=${FULFILMENT_ID}`,
      ])
    }
  })

  it("throws a failed send", async () => {
    const { container } = standIn({ failing: ["order-shipped"] })

    await expect(notifyOrderShipped(container, FULFILMENT_ID)).rejects.toThrow(
      "send_failed template=order-shipped"
    )
  })
})

/** The order above cancelled, with its refunds: what an earlier refund gave back, and the cancel's. */
const cancelledRow = (overrides: Record<string, unknown> = {}) =>
  orderRow({
    status: "canceled",
    payment_collections: [
      {
        payments: [
          {
            provider_id: "pp_razorpay_razorpay",
            amount: 1598,
            refunds: [
              { amount: 500, created_at: "2026-10-04T06:00:00.000Z" },
              { amount: 1098, created_at: "2026-10-05T06:00:00.000Z" },
            ],
          },
        ],
      },
    ],
    ...overrides,
  })

/** The shopper's cancelled email of the order above, as the Notification module is asked for it. */
const cancelledEmail = (refund_paise = 159_800, to = "asha@example.com", first_name = "Asha") => ({
  to,
  channel: "email",
  template: "order-cancelled",
  data: {
    ...ORDER_DATA,
    email: to,
    first_name,
    refund_paise,
    order_url: orderLink(),
  },
  idempotency_key: `cancelled:${ORDER_ID}`,
  resource_type: "order",
  resource_id: ORDER_ID,
})

describe("notifyOrderCancelled", () => {
  it("sends the account the cancelled email under the order's key, with everything its refunds gave back and the order's signed link", async () => {
    const { container, notifications, warnings } = standIn({ order: cancelledRow() })

    await notifyOrderCancelled(container, ORDER_ID)

    expect(notifications).toEqual([cancelledEmail()])
    expect(warnings).toEqual([])
  })

  it("counts no refund made before the order was, and each one since, though Medusa cancelled the payment", async () => {
    const refunded = (amount: number, created_at: string) => ({
      provider_id: "pp_razorpay_razorpay",
      amount: 1598,
      canceled_at: created_at,
      refunds: [{ amount, created_at, status: "succeeded" }],
    })
    // The order was made at 06:00: the first payment's order never was, and the shopper paid again.
    const before = refunded(1598, "2026-10-03T05:59:59.999Z")
    for (const [payments, refund_paise] of [
      [[before, refunded(1098, "2026-10-05T06:00:00.000Z")], 109_800],
      [[refunded(1598, "2026-10-03T06:00:00.000Z")], 159_800],
      [[before, { provider_id: "pp_cod_cod", amount: 1598, refunds: [] }], 0],
    ] as const) {
      const { container, notifications } = standIn({
        order: cancelledRow({ payment_collections: [{ payments }] }),
      })

      await notifyOrderCancelled(container, ORDER_ID)

      expect(notifications).toEqual([
        expect.objectContaining({ data: expect.objectContaining({ refund_paise }) }),
      ])
    }
  })

  it("tells a cash order, which nobody paid yet, that nothing comes back", async () => {
    const { container, notifications } = standIn({
      order: cancelledRow({
        payment_collections: [
          { payments: [{ provider_id: "pp_cod_cod", amount: 1598, refunds: [] }] },
        ],
      }),
    })

    await notifyOrderCancelled(container, ORDER_ID)

    expect(notifications).toEqual([
      expect.objectContaining({
        template: "order-cancelled",
        data: expect.objectContaining({ payment_method: "cod", refund_paise: 0 }),
      }),
    ])
  })

  it("writes to the account's own email and greets its first name, or none, whatever the order's email says", async () => {
    const priya = standIn({
      order: cancelledRow({
        email: "someone-else@example.com",
        customer: { email: "priya@example.com", first_name: "Priya", has_account: true },
      }),
    })
    await notifyOrderCancelled(priya.container, ORDER_ID)
    expect(priya.notifications).toEqual([cancelledEmail(159_800, "priya@example.com", "Priya")])

    const nameless = standIn({
      order: cancelledRow({ customer: { ...ACCOUNT, first_name: null } }),
    })
    await notifyOrderCancelled(nameless.container, ORDER_ID)
    expect(nameless.notifications).toEqual([cancelledEmail(159_800, "asha@example.com", "")])
  })

  // The store's own (ADR 0191): Medusa cancels an order whether or not Razorpay takes its refund.
  it("says what hasn't gone back yet when Razorpay didn't take the refund, and counts none that nobody answered for", async () => {
    const paid = {
      ...{ provider_id: "pp_razorpay_razorpay", amount: 1598, captures: [{ amount: 1598 }] },
      refunds: [
        { amount: 500, status: "succeeded", created_at: "2026-10-04T06:00:00.000Z" },
        { amount: 300, status: "pending", created_at: "2026-10-04T07:00:00.000Z" },
      ],
    }
    const { container, notifications } = standIn({
      order: cancelledRow({ payment_collections: [{ payments: [paid] }] }),
    })

    await notifyOrderCancelled(container, ORDER_ID)

    const email = cancelledEmail(50_000)
    expect(notifications).toEqual([{ ...email, data: { ...email.data, owed_paise: 109_800 } }])
  })

  // The store's own (ADR 0191): what was marked as paid is the operator's to send, whether or not Medusa
  // wrote a refund of it, and none of it is Razorpay's to give back.
  it("counts what was marked as paid as money that comes by UPI, though no refund of it was written, and not as owed by Razorpay", async () => {
    const payment = (provider_id: string, amount: number, refunds: object[]) => ({
      payments: [{ provider_id, amount, captures: [{ amount }], refunds }],
    })
    const refund = { amount: 1598, status: "succeeded", created_at: "2026-10-04T06:00:00.000Z" }
    for (const [refunds, refund_paise, owed_paise] of [
      [[refund], 159_800, undefined],
      [[], 0, 159_800],
    ] as const) {
      const { container, notifications } = standIn({
        order: cancelledRow({
          payment_collections: [
            payment("pp_razorpay_razorpay", 1598, [...refunds]),
            payment("pp_system_default", 1499, []),
          ],
        }),
      })
      await notifyOrderCancelled(container, ORDER_ID)
      const { data } = (notifications as { data: Record<string, unknown> }[])[0]!
      expect([data.refund_paise, data.owed_paise, data.by_upi_paise]).toEqual([
        refund_paise,
        owed_paise,
        149_900,
      ])
    }
  })

  it("sends nothing for an order the event names that isn't cancelled, so its key stays unspent, and says so in a warning", async () => {
    const { container, notifications, warnings } = standIn()

    await notifyOrderCancelled(container, ORDER_ID)

    expect(notifications).toEqual([])
    expect(warnings).toEqual([`cancelled email skipped: order not cancelled order_id=${ORDER_ID}`])
  })

  it("sends nothing for an order with notifications off, and only a warning for an order that has gone or that no account placed", async () => {
    const quiet = standIn({ order: cancelledRow({ no_notification: true }) })
    await notifyOrderCancelled(quiet.container, ORDER_ID)
    expect(quiet.notifications).toEqual([])
    expect(quiet.warnings).toEqual([])

    const gone = standIn({ order: null })
    await notifyOrderCancelled(gone.container, ORDER_ID)
    expect(gone.notifications).toEqual([])
    expect(gone.warnings).toEqual([`cancelled email skipped: order not found order_id=${ORDER_ID}`])

    for (const customer of [null, { ...ACCOUNT, has_account: false }]) {
      const guest = standIn({ order: cancelledRow({ customer }) })
      await notifyOrderCancelled(guest.container, ORDER_ID)
      expect(guest.notifications).toEqual([])
      expect(guest.warnings).toEqual([
        `cancelled email skipped: no account on the order order_id=${ORDER_ID}`,
      ])
    }
  })

  it("throws a failed send", async () => {
    const { container } = standIn({ order: cancelledRow(), failing: ["order-cancelled"] })

    await expect(notifyOrderCancelled(container, ORDER_ID)).rejects.toThrow(
      "send_failed template=order-cancelled"
    )
  })
})

/** The refund email of one refund of the order above, as the Notification module is asked for it. */
const refundEmail = (
  refund: Refund = REFUND,
  given: Partial<{ to: string; first_name: string; payment_method: string; utr: string }> = {}
) => {
  const { to = "asha@example.com", first_name = "Asha", payment_method = "razorpay" } = given
  return {
    to,
    channel: "email",
    template: "refund-initiated",
    data: {
      display_id: 1042,
      first_name,
      amount_paise: refund.amount * 100,
      payment_method,
      utr: given.utr ?? null,
      order_url: orderLink(),
    },
    idempotency_key: `refund:${refund.id}`,
    resource_type: "refund",
    resource_id: refund.id,
  }
}

/** The order above, paid in cash on delivery. */
const cashRow = () =>
  orderRow({
    payment_collections: [{ payments: [{ provider_id: "pp_cod_cod", amount: 1598, refunds: [] }] }],
  })

describe("notifyRefunds", () => {
  it("sends the account the refund email under the refund's key, with the amount, the order and the order's signed link", async () => {
    const { container, notifications, warnings } = standIn()

    await notifyRefunds(container, PAYMENT_ID)

    expect(notifications).toEqual([refundEmail()])
    expect(warnings).toEqual([])
  })

  it("sends one email for each refund of the payment that has succeeded, each under its own key", async () => {
    const later: Refund = { ...REFUND, id: "ref_02ONLINE", amount: 1148.5 }
    const pending: Refund = { ...REFUND, id: "ref_03PENDING", status: "pending" }
    const { container, notifications } = standIn({ payment: paymentRow([REFUND, pending, later]) })

    await notifyRefunds(container, PAYMENT_ID)

    expect(notifications).toEqual([refundEmail(), refundEmail(later)])
  })

  it("sends nothing for a payment refunded before its order was made, and an email for a refund since, though Medusa cancelled the payment", async () => {
    const [madeAt, before] = ["2026-10-03T06:00:00.000Z", "2026-10-03T05:59:59.999Z"]
    for (const [created_at, emails] of [
      [before, []],
      [madeAt, [refundEmail()]],
    ] as const) {
      const { container, notifications, warnings } = standIn({
        payment: {
          ...paymentRow([{ ...REFUND, created_at } as Refund]),
          canceled_at: before,
          payment_collection: { order: { id: ORDER_ID, created_at: madeAt } },
        },
      })

      await notifyRefunds(container, PAYMENT_ID)

      expect(notifications).toEqual(emails)
      expect(warnings).toEqual([])
    }
  })

  it("gives a cash-on-delivery refund's UTR from its note, trimmed", async () => {
    const upi: Refund = { ...REFUND, id: "ref_01UPI", note: " AXIS123456789012 " }
    const { container, notifications } = standIn({
      payment: paymentRow([upi]),
      order: cashRow(),
    })

    await notifyRefunds(container, PAYMENT_ID)

    expect(notifications).toEqual([
      refundEmail(upi, { payment_method: "cod", utr: "AXIS123456789012" }),
    ])
  })

  it("sends nothing for a cash refund still pending, whose note the cash provider hasn't checked", async () => {
    const pending: Refund = { ...REFUND, id: "ref_01UPI", note: "asha@okaxis", status: "pending" }
    const { container, notifications, warnings } = standIn({
      payment: paymentRow([pending]),
      order: cashRow(),
    })

    await notifyRefunds(container, PAYMENT_ID)

    expect(notifications).toEqual([])
    expect(warnings).toEqual([])
  })

  it("writes to the account's own email and greets its first name, or none, whatever the order's email says", async () => {
    const priya = standIn({
      order: orderRow({
        email: "someone-else@example.com",
        customer: { email: "priya@example.com", first_name: "Priya", has_account: true },
      }),
    })
    await notifyRefunds(priya.container, PAYMENT_ID)
    expect(priya.notifications).toEqual([
      refundEmail(REFUND, { to: "priya@example.com", first_name: "Priya" }),
    ])

    const nameless = standIn({ order: orderRow({ customer: { ...ACCOUNT, first_name: null } }) })
    await notifyRefunds(nameless.container, PAYMENT_ID)
    expect(nameless.notifications).toEqual([refundEmail(REFUND, { first_name: "" })])
  })

  it("leaves a cancelled order's refunds to the cancelled email, and sends nothing for an order with notifications off or a payment with no refund", async () => {
    for (const given of [
      { order: cancelledRow() },
      { order: orderRow({ no_notification: true }) },
      { payment: paymentRow([]) },
    ]) {
      const { container, notifications, warnings } = standIn(given)

      await notifyRefunds(container, PAYMENT_ID)

      expect(notifications).toEqual([])
      expect(warnings).toEqual([])
    }
  })

  // The store's own (ADR 0191): the cancelled email said that this one hadn't started yet.
  it("sends the refund email of a cancelled order for the refund that went after the cancellation alone", async () => {
    const canceled_at = "2026-10-05T06:00:00.000Z"
    const went = (id: string, updated_at: string) => ({ ...REFUND, id, updated_at })
    const late = went("ref_03LATE", "2026-10-05T06:12:00.000Z")
    const { container, notifications } = standIn({
      order: cancelledRow({ canceled_at }),
      payment: {
        id: PAYMENT_ID,
        refunds: [
          went("ref_01EARLIER", "2026-10-04T06:00:00.000Z"),
          went("ref_02CANCEL", "2026-10-05T05:59:59.900Z"),
          late,
        ],
        payment_collection: { order: { id: ORDER_ID, canceled_at } },
      },
    })

    await notifyRefunds(container, PAYMENT_ID)

    expect(notifications).toEqual([refundEmail(late)])
  })

  it.each([
    ["a payment that has gone", { payment: null }],
    ["a payment of no order", { payment: { ...paymentRow(), payment_collection: null } }],
    ["an order that has gone", { order: null }],
  ])("sends nothing for %s, and says so with the payment's id", async (_case, given) => {
    const { container, notifications, warnings } = standIn(given)

    await notifyRefunds(container, PAYMENT_ID)

    expect(notifications).toEqual([])
    expect(warnings).toEqual([
      `refund email skipped: no order for the payment payment_id=${PAYMENT_ID}`,
    ])
  })

  it("sends nothing for an order no account placed, and says so in a warning", async () => {
    for (const customer of [null, { ...ACCOUNT, has_account: false }]) {
      const { container, notifications, warnings } = standIn({ order: orderRow({ customer }) })

      await notifyRefunds(container, PAYMENT_ID)

      expect(notifications).toEqual([])
      expect(warnings).toEqual([
        `refund email skipped: no account on the order order_id=${ORDER_ID} payment_id=${PAYMENT_ID}`,
      ])
    }
  })

  it("throws a failed send", async () => {
    const { container } = standIn({ failing: ["refund-initiated"] })

    await expect(notifyRefunds(container, PAYMENT_ID)).rejects.toThrow(
      "send_failed template=refund-initiated"
    )
  })
})

describe("the order notifications subscriber", () => {
  it("sends the order's emails on order.placed, by the id the event carries", async () => {
    const { container, notifications } = standIn()

    expect(subscriberConfig.event).toBe("order.placed")
    await orderNotifications({
      event: { name: "order.placed", data: { id: ORDER_ID } },
      container,
    } as Parameters<typeof orderNotifications>[0])

    expect(notifications.map(({ template }) => template)).toEqual([
      "order-confirmed",
      "owner-new-order",
    ])
  })
})

describe("the shipped email's subscriber", () => {
  it("sends the shipped email on shipment.created, by the fulfilment's id the event carries, and none for a shipment that asked for no notification", async () => {
    const { container, notifications } = standIn()
    const shipped = (no_notification?: boolean) =>
      shippedSubscriber({
        event: { name: "shipment.created", data: { id: FULFILMENT_ID, no_notification } },
        container,
      } as Parameters<typeof shippedSubscriber>[0])

    expect(shippedConfig.event).toBe("shipment.created")
    await shipped(true)
    expect(notifications).toEqual([])

    await shipped(false)
    expect(notifications).toEqual([shippedEmail()])
  })
})

describe("the cancelled email's subscriber", () => {
  it("sends the cancelled email on order.canceled, by the order's id the event carries", async () => {
    const { container, notifications } = standIn({ order: cancelledRow() })

    expect(cancelledConfig.event).toBe("order.canceled")
    await cancelledSubscriber({
      event: { name: "order.canceled", data: { id: ORDER_ID } },
      container,
    } as Parameters<typeof cancelledSubscriber>[0])

    expect(notifications).toEqual([cancelledEmail()])
  })
})

describe("the refund email's subscriber", () => {
  it("sends the refund emails on payment.refunded, by the payment's id the event carries", async () => {
    const { container, notifications } = standIn()

    expect(refundConfig.event).toBe("payment.refunded")
    await refundSubscriber({
      event: { name: "payment.refunded", data: { id: PAYMENT_ID } },
      container,
    } as Parameters<typeof refundSubscriber>[0])

    expect(notifications).toEqual([refundEmail()])
  })
})

// An email that fails is the bus's to try again (ADR 0164), so Sentry hears of the event's last try
// alone: the run that starts 127 minutes after the event, or later. Sentry's client keeps each event.
describe("an order email that fails", () => {
  const reported: Sentry.ErrorEvent[] = []

  beforeAll(() => {
    Sentry.initWithoutDefaultIntegrations({
      dsn: "https://public@sentry.invalid/1",
      transport: (options) => Sentry.createTransport(options, async () => ({})),
      beforeSend: (event) => (reported.push(event), null),
    })
  })

  beforeEach(() => {
    reported.length = 0
  })

  afterAll(async () => {
    await Sentry.close()
  })

  type Subscriber = (args: never) => Promise<void>
  type Scene = NonNullable<Parameters<typeof standIn>[0]>

  /** Runs a subscriber this many minutes after its event; whether it threw, its error lines, and what Sentry got. */
  async function runAfter(minutes: number, subscriber: Subscriber, id: string, scene: Scene) {
    const { container, errors } = standIn(scene)
    const metadata = { published_at: new Date(SENT_AT.getTime() - minutes * 60_000) }
    const event = { name: "an event", data: { id }, metadata }
    const threw = await subscriber({ event, container } as never).then(
      () => false,
      () => true
    )
    await Sentry.flush(2_000)
    const tags = reported.splice(0).map((one) => one.tags)
    return { threw, errors, tags }
  }

  /** The one line in the log that a failure with these names leaves. */
  const lineOf = (names: Readonly<Record<string, string>>) =>
    ["email_not_sent", ...Object.entries(names).map((fact) => fact.join("=")), "cause=Error"].join(
      " "
    )

  it.each([
    [
      "confirmation",
      orderNotifications,
      ORDER_ID,
      { failing: ["order-confirmed"] },
      { template: "order-confirmed", order: ORDER_ID },
    ],
    [
      "alert",
      orderNotifications,
      ORDER_ID,
      { failing: ["owner-new-order"] },
      { template: "owner-new-order", order: ORDER_ID },
    ],
    [
      "shipped email",
      shippedSubscriber,
      FULFILMENT_ID,
      { failing: ["order-shipped"] },
      { template: "order-shipped", fulfillment: FULFILMENT_ID, order: ORDER_ID },
    ],
    [
      "cancelled email",
      cancelledSubscriber,
      ORDER_ID,
      { failing: ["order-cancelled"], order: cancelledRow() },
      { template: "order-cancelled", order: ORDER_ID },
    ],
    [
      "refund email",
      refundSubscriber,
      PAYMENT_ID,
      { failing: ["refund-initiated"] },
      { template: "refund-initiated", refund: REFUND.id, order: ORDER_ID },
    ],
  ])(
    "logs the %s on each try, with its order, reports it on its event's last alone, and throws on each",
    async (_email, subscriber, id, scene, tags) => {
      const earlier = await runAfter(126, subscriber, id, scene)
      expect(earlier).toEqual({ threw: true, errors: [lineOf(tags)], tags: [] })

      const last = await runAfter(127, subscriber, id, scene)
      expect(last).toEqual({
        threw: true,
        errors: [lineOf(tags)],
        tags: [{ label: "email_not_sent", ...tags }],
      })
    }
  )

  // The store's failure to read an order, such as a database that is away, is an email nobody got
  // too, though no send ever began.
  it.each([
    [
      "a new order's emails",
      orderNotifications,
      ORDER_ID,
      { unreadable: "order" },
      { template: "order-confirmed,owner-new-order", order: ORDER_ID },
    ],
    [
      "the shipped email",
      shippedSubscriber,
      FULFILMENT_ID,
      { unreadable: "order" },
      { template: "order-shipped", fulfillment: FULFILMENT_ID, order: ORDER_ID },
    ],
    [
      "the shipped email, whose parcel can't be read either,",
      shippedSubscriber,
      FULFILMENT_ID,
      { unreadable: "fulfillment" },
      { template: "order-shipped", fulfillment: FULFILMENT_ID },
    ],
    [
      "the cancelled email",
      cancelledSubscriber,
      ORDER_ID,
      { unreadable: "order" },
      { template: "order-cancelled", order: ORDER_ID },
    ],
    [
      "the refund email",
      refundSubscriber,
      PAYMENT_ID,
      { unreadable: "order" },
      { template: "refund-initiated", payment: PAYMENT_ID, order: ORDER_ID },
    ],
  ])(
    "logs a failure before the send of %s on each try, and reports it once on the last",
    async (_email, subscriber, id, scene, tags) => {
      const earlier = await runAfter(126, subscriber, id, scene)
      expect(earlier).toEqual({ threw: true, errors: [lineOf(tags)], tags: [] })

      const last = await runAfter(127, subscriber, id, scene)
      expect(last).toEqual({
        threw: true,
        errors: [lineOf(tags)],
        tags: [{ label: "email_not_sent", ...tags }],
      })
    }
  )

  // The follow-up job (ADR 0168) asks for the one email that is owed, and knows its order already.
  it.each([
    [
      "the alert",
      (container: MedusaContainer) =>
        notifyOrderPlaced(container, ORDER_ID, { only: `owner-order:${ORDER_ID}` }),
      { unreadable: "order" },
      { template: "owner-new-order", order: ORDER_ID },
    ],
    [
      "the shipped email",
      (container: MedusaContainer) =>
        notifyOrderShipped(container, FULFILMENT_ID, { orderId: ORDER_ID }),
      { unreadable: "fulfillment" },
      { template: "order-shipped", fulfillment: FULFILMENT_ID, order: ORDER_ID },
    ],
    [
      "a refund's email",
      (container: MedusaContainer) =>
        notifyRefunds(container, PAYMENT_ID, { only: `refund:${REFUND.id}`, orderId: ORDER_ID }),
      { unreadable: "payment" },
      { template: "refund-initiated", payment: PAYMENT_ID, order: ORDER_ID },
    ],
  ])(
    "names %s and its order when the job asked for it and nothing could be read",
    async (_email, send, scene, tags) => {
      await expect(send(standIn(scene).container)).rejects.toThrow("Connection terminated")
      await Sentry.flush(2_000)
      expect(reported.map((one) => one.tags)).toEqual([{ label: "email_not_sent", ...tags }])
    }
  )
})

// The follow-up job (ADR 0168) sends what is owed by itself: an email of the same order that failed
// has a time of its own, and one that nobody is owed would log its warning at every run.
describe("one email of several", () => {
  it("is the confirmation or the alert alone, with no word of the other", async () => {
    const whole = standIn()
    await notifyOrderPlaced(whole.container, ORDER_ID, { only: `order-confirmed:${ORDER_ID}` })
    expect(whole.notifications).toEqual([confirmation()])

    const guest = standIn({ order: orderRow({ customer: null }) })
    await notifyOrderPlaced(guest.container, ORDER_ID, { only: `owner-order:${ORDER_ID}` })
    expect(guest.notifications).toEqual([alert()])
    expect(guest.warnings).toEqual([])
  })

  it("is one refund's email of a payment refunded twice", async () => {
    const second = { ...REFUND, id: "ref_02ONLINE", amount: 100 }
    const { container, notifications } = standIn({ payment: paymentRow([REFUND, second]) })
    await notifyRefunds(container, PAYMENT_ID, { only: `refund:${second.id}` })
    expect(notifications.map(({ idempotency_key }) => idempotency_key)).toEqual([
      `refund:${second.id}`,
    ])
  })
})

// The order's signed link (ADR 0145): every email to the shopper carries a token of its own,
// minted as it goes, that opens that order alone for 7 days from its send.
describe("the order's signed link", () => {
  /** The token in an email's link to the order, after "/order/" on the storefront. */
  const tokenOf = (notification: Record<string, unknown> | undefined) => {
    const data = notification?.data as { order_url?: string } | undefined
    const url = new URL(String(data?.order_url))
    expect(url.origin).toBe(new URL(settings().storefrontUrl).origin)
    expect(url.pathname).toMatch(/^\/order\/[^/]+$/)
    return url.pathname.slice("/order/".length)
  }

  it("links each email to the shopper to /order/ and a token that opens that order for 7 days from its send, and the alert to Admin alone", async () => {
    const placed = standIn()
    await notifyOrderPlaced(placed.container, ORDER_ID)
    const shipped = standIn()
    await notifyOrderShipped(shipped.container, FULFILMENT_ID)
    const cancelled = standIn({ order: cancelledRow() })
    await notifyOrderCancelled(cancelled.container, ORDER_ID)
    const refunded = standIn()
    await notifyRefunds(refunded.container, PAYMENT_ID)
    const [confirmed, alerted] = placed.notifications
    const emails = [
      confirmed,
      ...shipped.notifications,
      ...cancelled.notifications,
      ...refunded.notifications,
    ]

    expect(alerted?.data).not.toHaveProperty("order_url")
    expect(emails.map((email) => email?.template)).toEqual([
      "order-confirmed",
      "order-shipped",
      "order-cancelled",
      "refund-initiated",
    ])
    const lastSecond = new Date(SENT_AT.getTime() + 7 * DAY_MS - 1_000)
    const sevenDaysOn = new Date(SENT_AT.getTime() + 7 * DAY_MS)
    for (const email of emails) {
      const token = tokenOf(email)
      expect(verifyOrderToken(token, lastSecond)).toEqual({ order_id: ORDER_ID, scope: "view" })
      expect(verifyOrderToken(token, sevenDaysOn)).toBeNull()
    }
  })

  it("mints a fresh link for each email, so a later email's link opens the order for 7 days from its own send", async () => {
    const placed = standIn()
    await notifyOrderPlaced(placed.container, ORDER_ID)
    putClockBack()
    putClockBack = overrideClock(() => new Date(SENT_AT.getTime() + 3 * DAY_MS))
    const shipped = standIn()
    await notifyOrderShipped(shipped.container, FULFILMENT_ID)

    const eightDaysOn = new Date(SENT_AT.getTime() + 8 * DAY_MS)
    expect(verifyOrderToken(tokenOf(placed.notifications[0]), eightDaysOn)).toBeNull()
    expect(verifyOrderToken(tokenOf(shipped.notifications[0]), eightDaysOn)).toEqual({
      order_id: ORDER_ID,
      scope: "view",
    })
  })
})
