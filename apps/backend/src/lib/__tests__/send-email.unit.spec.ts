import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import * as Sentry from "@sentry/node"

import { isUnderWay as isEmailUnderWay } from "../locks"
import { sendTransactionalEmail } from "../send-email"
import { sentryOptions } from "../sentry"
import { isLastTry } from "../tries"

// The seam is the send helper as an email subscriber runs it, and Sentry's
// transport: the SDK starts with the backend's own options, scrubber
// included, against a transport that keeps each envelope instead of sending
// it, as in sentry.unit.spec.ts. The Notification module is a stand-in that
// fails every send as Medusa does: it throws with the provider's words.
//
// The old file, with this store's 8 tries (ADR 0164) where the old store had 5. The send itself
// reports a failure (ADR 0150), under the record it is about, and is told whether its run is the
// event's last try.

const sent: Sentry.ErrorEvent[] = []
/** The lines the helper logs as errors. */
const lines: string[] = []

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
  lines.length = 0
})

afterAll(async () => {
  await Sentry.close()
})

const ADDRESS = "asha@example.com"

/**
 * A container whose Notification module fails every send, naming the address in its words. No email
 * has a row yet, and no other run holds its lock.
 */
function failingSends(
  why: Error = new MedusaError(
    MedusaError.Types.UNEXPECTED_STATE,
    `Failed to send notification with id noti_01FAILED0:\nMessageRejected: Email address is not verified: ${ADDRESS}`
  )
): MedusaContainer {
  const notifications = {
    listNotifications: async () => [],
    createNotifications: async () => {
      throw why
    },
  }
  const locking = { execute: (_key: string, job: () => Promise<unknown>) => job() }
  return containerOf({ [Modules.NOTIFICATION]: notifications, [Modules.LOCKING]: locking })
}

/** A container where another run holds every lock past the wait, in Medusa's own words for it. */
function sendsUnderWay(): MedusaContainer {
  const locking = {
    execute: async () => {
      throw new MedusaError(MedusaError.Types.CONFLICT, "Timed-out acquiring lock.")
    },
  }
  return containerOf({ [Modules.LOCKING]: locking })
}

const logger = { error: (line: string) => void lines.push(line) }
const containerOf = (services: Record<string, unknown>) => {
  const all: Record<string, unknown> = { ...services, [ContainerRegistrationKeys.LOGGER]: logger }
  return { resolve: (key: string) => all[key] } as unknown as MedusaContainer
}

const MINUTE = 60_000
const publishedAgo = (ms: number) => ({ metadata: { published_at: new Date(Date.now() - ms) } })

/** Sends as a subscriber does for an event, or as a script does, for none. */
const send = (container: MedusaContainer, event?: ReturnType<typeof publishedAgo>) =>
  sendTransactionalEmail(
    container,
    {
      template: "order-confirmed",
      to: ADDRESS,
      data: {} as never,
      idempotencyKey: "order-confirmed:order_01",
      resource: { type: "order", id: "order_01" },
    },
    event && { lastTry: isLastTry(event) }
  )

describe("a failed send", () => {
  it("raises one Sentry error on the event's last try, tagged with the template and the order, and still throws", async () => {
    // The bus's eighth and last try starts 1 + 2 + 4 + 8 + 16 + 32 + 64 minutes after the event
    // was published, at the soonest.
    await expect(send(failingSends(), publishedAgo(127 * MINUTE))).rejects.toThrow(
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

  it("raises nothing for a failure on an earlier try, which the bus tries again", async () => {
    // The seventh try starts 63 minutes after the event at the soonest, and each send gives up
    // within about 35 s.
    await expect(send(failingSends(), publishedAgo(126 * MINUTE))).rejects.toThrow(
      "Failed to send notification"
    )
    await Sentry.flush(2_000)

    expect(sent).toHaveLength(0)
  })

  // The store's own (ADR 0164): the scripts and the follow-up job send with no event behind them.
  it("raises its error at once for a sender that says nothing of its tries", async () => {
    await expect(send(failingSends())).rejects.toThrow("Failed to send notification")
    await Sentry.flush(2_000)

    expect(sent.map(({ tags }) => tags?.label)).toEqual(["email_not_sent"])
  })

  // The store's own (ADR 0150): the log keeps every failure. The provider's own line says why SES
  // refused one, but not whose it was, and it says nothing of a send that never reached it.
  it("leaves one line in the log on every try, which names the template and the order, and no address", async () => {
    // As Medusa throws what its provider throws, and as its database refuses the email's row.
    const byProvider = new Error(
      "Failed to send notification with id noti_01FAILED0:\nemail not sent"
    )
    const byDatabase = Object.assign(
      new Error(`insert into "notification" values ('${ADDRESS}')`),
      {
        name: "DriverException",
        code: "57014",
      }
    )
    for (const event of [publishedAgo(0), publishedAgo(127 * MINUTE)]) {
      await expect(send(failingSends(byProvider), event)).rejects.toBe(byProvider)
      await expect(send(failingSends(byDatabase), event)).rejects.toBe(byDatabase)
    }

    const tried = [
      "email_not_sent template=order-confirmed order=order_01 cause=Error",
      "email_not_sent template=order-confirmed order=order_01 cause=DriverException 57014",
    ]
    expect(lines).toEqual([...tried, ...tried])
  })
})

// The store's own (ADR 0164): the run that holds an email's lock sends it, and reports it if it
// can't.
describe("a send that meets another run sending the email", () => {
  it("throws, so the bus tries it again, and raises nothing in Sentry, even on the last try", async () => {
    for (const event of [undefined, publishedAgo(127 * MINUTE)]) {
      const answer: unknown = await send(sendsUnderWay(), event).catch((error: unknown) => error)

      expect(answer).toBeInstanceOf(Error)
      expect(isEmailUnderWay(answer)).toBe(true)
      expect(String(answer)).not.toContain(ADDRESS)
    }
    await Sentry.flush(2_000)
    expect(sent).toHaveLength(0)
    expect(lines).toEqual([])
  })
})
