import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import * as Sentry from "@sentry/node"

import { sendTransactionalEmail } from "../send-email"
import { sentryOptions } from "../sentry"

// The seam is the send helper as an email subscriber runs it, and Sentry's
// transport: the SDK starts with the backend's own options, scrubber
// included, against a transport that keeps each envelope instead of sending
// it, as in sentry.unit.spec.ts. The Notification module is a stand-in that
// fails every send as Medusa does: it throws with the provider's words.
//
// The old file, for an event bus that never tries again (ADR 0150): each failed send is the last, so
// the send itself reports it, under the record it is about. The old second case, a failure the bus
// retries, waits for the bus that does.

const sent: Sentry.ErrorEvent[] = []

function eventsOf(body: string | Uint8Array): Sentry.ErrorEvent[] {
  const lines = (typeof body === "string" ? body : new TextDecoder().decode(body)).split("\n")
  const events: Sentry.ErrorEvent[] = []
  for (let at = 1; at < lines.length - 1; at += 2) {
    const item = JSON.parse(lines[at] as string) as { type?: string }
    if (item.type === "event") events.push(JSON.parse(lines[at + 1] as string))
  }
  return events
}

beforeAll(() => {
  Sentry.init({
    ...sentryOptions({
      dsn: "https://public@sentry.invalid/1",
      environment: "test",
      release: "test",
    }),
    transport: (options) =>
      Sentry.createTransport(options, async (request) => {
        sent.push(...eventsOf(request.body))
        return {}
      }),
  })
})

beforeEach(() => {
  sent.length = 0
})

afterAll(async () => {
  await Sentry.close()
})

const ADDRESS = "asha@example.com"

/** A container whose Notification module fails every send, naming the address in its words. */
function failingSends(): MedusaContainer {
  const notifications = {
    createNotifications: async () => {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Failed to send notification with id noti_01FAILED0:\nMessageRejected: Email address is not verified: ${ADDRESS}`
      )
    },
  }
  return { resolve: () => notifications } as unknown as MedusaContainer
}

const send = (container: MedusaContainer) =>
  sendTransactionalEmail(container, {
    template: "order-confirmed",
    to: ADDRESS,
    data: {} as never,
    idempotencyKey: "order-confirmed:order_01",
    resource: { type: "order", id: "order_01" },
  })

describe("a failed send", () => {
  it("raises one Sentry error, tagged with the template and the order, and still throws", async () => {
    await expect(send(failingSends())).rejects.toThrow(
      "Failed to send notification with id noti_01FAILED0"
    )
    await Sentry.flush(2_000)

    expect(sent).toHaveLength(1)
    expect(sent[0]!.tags).toEqual({
      label: "email_not_sent",
      template: "order-confirmed",
      order: "order_01",
    })
    expect(sent[0]!.exception?.values?.at(-1)?.value).toBe(
      "Failed to send notification with id noti_01FAILED0:\nMessageRejected: Email address is not verified: [email]"
    )
    expect(JSON.stringify(sent[0])).not.toContain(ADDRESS)
  })
})
