import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"
import * as Sentry from "@sentry/node"

import { COD_PROVIDER_ID } from "../../modules/cod"
import { LOGISTICS_MODULE } from "../../modules/logistics"
import captureCodOnDelivery from "../../subscribers/capture-cod-on-delivery"

// The store's own (the old store's Issue 366, ADR 0150). The courier has collected the cash, so a
// capture that fails leaves an order that reads unpaid. The event bus tries it again, and Sentry
// hears of the last try alone (ADR 0164). The seam is the subscriber, with Medusa's capture workflow
// and Query stood in for, and Sentry's client keeping each event.

jest.mock("@medusajs/medusa/core-flows", () => ({ capturePaymentWorkflow: jest.fn() }))

const events: Sentry.ErrorEvent[] = []

beforeAll(() => {
  Sentry.initWithoutDefaultIntegrations({
    dsn: "https://public@sentry.invalid/1",
    transport: (options) => Sentry.createTransport(options, async () => ({})),
    beforeSend: (event) => (events.push(event), null),
  })
})

beforeEach(() => {
  events.length = 0
})

afterAll(async () => {
  await Sentry.close()
})

const DELIVERED = {
  order_id: "order_01",
  order: {
    payment_collections: [{ payments: [{ id: "pay_01", provider_id: COD_PROVIDER_ID }] }],
    fulfillments: [{ id: "ful_01", delivered_at: "2026-10-11T09:15:00.000Z" }],
  },
}

/** How long after its event a run starts, in minutes: the last try comes 127 minutes on, or later. */
const LAST_TRY = 127
const EARLIER_TRY = 126

/** Runs the subscriber for a delivered fulfilment; what it threw, and the lines it logged as errors. */
async function deliver(
  read: () => Promise<unknown>,
  run: () => Promise<unknown>,
  minutesOn: number = 0,
  stage = "label_ready"
) {
  jest.mocked(capturePaymentWorkflow).mockReturnValue({ run } as never)
  const errors: string[] = []
  const parts: Record<string, unknown> = {
    [ContainerRegistrationKeys.QUERY]: { graph: read },
    [Modules.LOCKING]: { execute: (_key: string, job: () => Promise<void>) => job() },
    [Modules.PAYMENT]: { retrievePayment: async () => ({ captured_at: null, captures: [] }) },
    [LOGISTICS_MODULE]: { listShipments: async () => [{ stage, fulfillment_id: "ful_01" }] },
    [ContainerRegistrationKeys.LOGGER]: {
      info: () => {},
      error: (line: string) => void errors.push(line),
    },
  }
  const metadata = { published_at: new Date(Date.now() - minutesOn * 60_000) }
  const thrown = await captureCodOnDelivery({
    event: { name: "delivery.created", data: { id: "ful_01" }, metadata },
    container: { resolve: (name: string) => parts[name] },
  } as never).then(
    () => undefined,
    (error: unknown) => error
  )
  await Sentry.flush(2_000)
  return { thrown, errors }
}

describe("a cash payment at the courier's Delivered", () => {
  it("is captured, and nothing is reported", async () => {
    const run = jest.fn().mockResolvedValue({})
    const { thrown, errors } = await deliver(async () => ({ data: [DELIVERED] }), run)

    expect(run).toHaveBeenCalledWith({ input: { payment_id: "pay_01" } })
    expect([thrown, errors, events]).toEqual([undefined, [], []])
  })

  // Somebody marked it as delivered in Admin all the same (ADR 0192).
  it("isn't captured for a parcel that the courier brought back to the warehouse", async () => {
    const run = jest.fn().mockResolvedValue({})
    const { thrown, errors } = await deliver(async () => ({ data: [DELIVERED] }), run, 0, "rto")

    expect(run).not.toHaveBeenCalled()
    expect([thrown, errors, events]).toEqual([undefined, [], []])
  })

  it("is reported with its order and its fulfilment when the capture fails on the last try, and still throws", async () => {
    const gone = new Error("Connection terminated unexpectedly")
    const { thrown, errors } = await deliver(
      async () => ({ data: [DELIVERED] }),
      () => Promise.reject(gone),
      LAST_TRY
    )

    expect(thrown).toBe(gone)
    expect(errors).toEqual([
      "cod_capture_failed order_id=order_01 fulfillment_id=ful_01 cause=Error",
    ])
    expect(events.map(({ tags }) => tags)).toEqual([
      { label: "cod_capture_failed", order_id: "order_01", fulfillment_id: "ful_01" },
    ])
  })

  it("is reported with no order when the order can't be read on the last try", async () => {
    const { errors } = await deliver(
      () => Promise.reject(new Error("no database")),
      jest.fn(),
      LAST_TRY
    )

    expect(errors).toEqual(["cod_capture_failed order_id=none fulfillment_id=ful_01 cause=Error"])
    expect(events).toHaveLength(1)
  })

  it("is only logged when the capture fails on an earlier try, and throws, so the bus tries again", async () => {
    const gone = new Error("Connection terminated unexpectedly")
    const { thrown, errors } = await deliver(
      async () => ({ data: [DELIVERED] }),
      () => Promise.reject(gone),
      EARLIER_TRY
    )

    expect(thrown).toBe(gone)
    expect(errors).toEqual([
      "cod_capture_failed order_id=order_01 fulfillment_id=ful_01 cause=Error",
    ])
    expect(events).toEqual([])
  })
})
