import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import * as Sentry from "@sentry/node"

import { INVOICING_MODULE } from "../../modules/invoicing"
import invoiceCreditNote from "../../subscribers/invoice-credit-note"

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
