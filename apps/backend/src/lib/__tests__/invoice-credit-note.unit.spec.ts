import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import * as Sentry from "@sentry/node"

import { INVOICING_MODULE } from "../../modules/invoicing"
import { taxCorrections } from "../../modules/invoicing/corrections"
import invoiceCreditNote from "../../subscribers/invoice-credit-note"
import { readOrderTaxes } from "../tax-corrections"

// The store's own (ADR 0164). The tax corrections of a cancelled, returned or refunded order start
// from its event, and the event bus tries again what fails, so Sentry hears of the last try alone.
// The seam is the subscriber, with a database that is away and Sentry's client keeping each event.
// The corrections themselves are integration-tests/http/credit-note.spec.ts's.

const events: Sentry.ErrorEvent[] = []

beforeAll(() => {
  Sentry.initWithoutDefaultIntegrations({
    dsn: "https://public@sentry.invalid/1",
    transport: (options) => Sentry.createTransport(options, async () => ({})),
    beforeSend: (event) => (events.push(event), null),
  })
})

afterAll(async () => {
  await Sentry.close()
})

/** Runs the subscriber this many minutes after its event: its error lines, and what Sentry got. */
async function runAfter(minutes: number, name: string, data: object) {
  const errors: string[] = []
  const away = () => Promise.reject(new Error("Connection terminated unexpectedly"))
  const parts: Record<string, unknown> = {
    [ContainerRegistrationKeys.QUERY]: { graph: away },
    [ContainerRegistrationKeys.LOGGER]: { error: (line: string) => void errors.push(line) },
    [Modules.LOCKING]: { execute: (_key: string, job: () => Promise<unknown>) => job() },
    [INVOICING_MODULE]: { listTaxDocuments: away },
  }
  const metadata = { published_at: new Date(Date.now() - minutes * 60_000) }
  const container = { resolve: (key: string) => parts[key] }
  const run = invoiceCreditNote({ event: { name, data, metadata }, container } as never)
  await expect(run).rejects.toThrow("Connection terminated unexpectedly")
  await Sentry.flush(2_000)
  return { errors, tags: events.splice(0).map(({ tags }) => tags) }
}

describe("a tax correction that can't read what it needs", () => {
  it.each([
    ["order.canceled", { id: "order_01" }, { order_id: "order_01", correction: "unknown" }],
    [
      "order.return_received",
      { order_id: "order_01", return_id: "return_01" },
      { order_id: "order_01", correction: "unknown" },
    ],
    [
      "payment.refunded",
      { id: "pay_01" },
      { order_id: "none", correction: "unknown", payment_id: "pay_01" },
    ],
  ])("is logged on each try of %s, and reported once on the last", async (name, data, ids) => {
    const named = Object.entries(ids).map(([key, id]) => `${key}=${id}`)
    const line = ["tax_correction_failed", ...named, "cause=Error"].join(" ")

    expect(await runAfter(126, name, data)).toEqual({ errors: [line], tags: [] })
    expect(await runAfter(127, name, data)).toEqual({
      errors: [line],
      tags: [{ label: "tax_correction_failed", ...ids }],
    })
  })
})

// ADR 0168: a payment refunded before its order was made never paid for the order.
describe("what an order's tax documents are asked for a payment refunded before the order was made", () => {
  const madeAt = "2026-12-22T06:00:00.000Z"
  const before = "2026-12-22T05:59:59.999Z"
  const after = "2026-12-22T07:00:00.000Z"
  const captures = [{ id: "capt_1" }]
  const payment = (refund: string, created_at: string, changes: object = {}) => ({
    captures,
    refunds: [{ id: refund, amount: 100, status: "succeeded", created_at }],
    ...changes,
  })

  /** The refunds and returns of an invoiced order with these payments that ask for a credit note. */
  async function asked(...payments: object[]): Promise<string[]> {
    const order = {
      id: "order_1",
      created_at: madeAt,
      canceled_at: null,
      fulfillments: [{ shipped_at: after }],
      payment_collections: [{ payments }],
    }
    const received = {
      id: "return_1",
      order_id: "order_1",
      received_at: after,
      updated_at: after,
      items: [{ item_id: "ordli_1", received_quantity: 1, reason: { value: "rto" } }],
    }
    const invoice = { order_id: "order_1", kind: "invoice", status: "issued", issued_at: madeAt }
    const parts: Record<string, unknown> = {
      [ContainerRegistrationKeys.QUERY]: {
        graph: async ({ entity }: { entity: string }) => ({
          data: entity === "order" ? [order] : [received],
        }),
      },
      [INVOICING_MODULE]: {
        listTaxDocuments: async ({ kind }: { kind: string }) =>
          kind === "invoice" ? [invoice] : [],
      },
    }
    const container = { resolve: (key: string) => parts[key] }
    const [facts] = await readOrderTaxes(container as never, ["order_1"])
    return [
      ...taxCorrections(facts!, { event: "refunded" }),
      ...taxCorrections(facts!, { event: "return_received", return_id: "return_1" }),
    ].flatMap((correction) => (correction.kind === "credit_note" ? [correction.ref] : []))
  }

  it("is nothing for that refund, and a note for each refund of the payment that stands", async () => {
    const stands = { captures, refunds: [] }
    expect(await asked(payment("ref_1", before), stands)).toEqual([])
    expect(await asked(payment("ref_1", before), payment("ref_2", after))).toEqual(["ref_2"])
    expect(await asked(payment("ref_1", madeAt))).toEqual(["ref_1"])
  })

  it("is the note of a return when the order itself is unpaid, as one then placed in cash", async () => {
    const cash = { captures: [], refunds: [] }
    expect(await asked(payment("ref_1", before), cash)).toEqual(["return_1"])
    expect(await asked(cash)).toEqual(["return_1"])
  })

  it("is a note for a refund of the order's own payment that Medusa cancelled, as one captured in part", async () => {
    const cancelled = { captured_at: null, canceled_at: after }
    expect(await asked(payment("ref_1", after, cancelled))).toEqual(["ref_1"])
  })
})
