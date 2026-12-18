import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { config } from "../../config/env"
import { INVOICING_MODULE } from "../../modules/invoicing"
import orderNotifications, {
  config as subscriberConfig,
} from "../../subscribers/order-notifications"
import { notifyOrderPlaced } from "../order-notifications"

// The store's own cases (ADR 0139): the two emails of a new order, and the subscriber that sends
// them on `order.placed`, against a stand-in container whose Query holds the order with its
// customer, and Medusa's Notification module, which records each notification it is asked for.
// The confirmation goes to the account's own email, never the order's, which a signed-in shopper
// can set to any address; the alert goes to ORDER_ALERT_EMAIL, which the tests' setup sets. The
// sends themselves, their keys keeping each to one, and the emails reaching the fake SES are
// proved by integration-tests/http/checkout-confirm.spec.ts.

const ORDER_ID = "order_01EMAILS"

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

/** A container with the order, which may be gone (null), and a Notification module that may fail templates. */
function standIn({
  order = orderRow() as Record<string, unknown> | null,
  failing = [] as string[],
} = {}) {
  const notifications: Record<string, unknown>[] = []
  const warnings: string[] = []
  const services: Record<string, unknown> = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters }: { entity: string; filters: { id: string } }) => ({
        data: entity === "order" && order && filters.id === order.id ? [order] : [],
      }),
    },
    // No order here has an invoice.
    [INVOICING_MODULE]: { listTaxDocuments: async () => [] },
    [Modules.NOTIFICATION]: {
      createNotifications: async (notification: Record<string, unknown>) => {
        if (failing.includes(String(notification.template))) {
          throw new Error(`send_failed template=${String(notification.template)}`)
        }
        notifications.push(notification)
        return { id: `noti_${notifications.length}` }
      },
    },
    [ContainerRegistrationKeys.LOGGER]: { warn: (line: string) => void warnings.push(line) },
  }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer
  return { container, notifications, warnings }
}

const settings = () => {
  if (config.phase !== "run") throw new Error("the unit tests run with the run phase's settings")
  return config
}

/** The shopper's confirmation of the order above, as the Notification module is asked for it. */
const confirmation = (to = "asha@example.com", first_name = "Asha") => ({
  to,
  channel: "email",
  template: "order-confirmed",
  data: {
    ...ORDER_DATA,
    email: to,
    first_name,
    order_url: new URL(`/account/orders/${ORDER_ID}`, settings().storefrontUrl).href,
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
  it("sends the account its confirmation, with the order on the account's page, and the operator the alert, with the order in Admin, each under its key", async () => {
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
