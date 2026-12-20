import * as Sentry from "@sentry/node"

import { captureError, sentryOptions } from "../sentry"

// The seam is what leaves the process: the SDK starts here with the options
// the backend starts it with in production, against a transport that keeps
// each envelope it is handed instead of sending it, so the test reads the
// event as Sentry would receive it, after the shared scrubber (04 F.9). The
// backend's own start reads the env module's SENTRY_DSN, which is empty in
// development and CI, so the test's client is the one captureError reaches.

const SHA = "1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd439"
const TOKEN = "eyJvIjoib3JkZXJfMDEifQ.q1w2-E3r4_T5y6"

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
    ...sentryOptions({ dsn: "https://public@sentry.invalid/1", environment: "test", release: SHA }),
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

describe("sentryOptions", () => {
  it("names the environment and the deployed SHA as the release", async () => {
    captureError(new Error("boom"), { label: "settle_failed" })
    await Sentry.flush(2_000)

    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ environment: "test", release: SHA })
  })

  it("raises an unhandled rejection with its cause, and leaves the process running", async () => {
    const cause = new Error("connect ECONNREFUSED 127.0.0.1:6379")
    const reason = Object.assign(new Error("Redis is unavailable"), { cause })

    process.emit("unhandledRejection", reason, Promise.resolve())
    await Sentry.flush(2_000)

    expect(sent).toHaveLength(1)
    expect(sent[0]!.exception?.values?.map((value) => value.value)).toEqual([
      "connect ECONNREFUSED 127.0.0.1:6379",
      "Redis is unavailable",
    ])
  })
})

describe("captureError", () => {
  it("raises the error under its fixed tags, with nothing about the request", async () => {
    captureError(new TypeError("Cannot read properties of undefined (reading 'id')"), {
      method: "POST",
      route: "/store/payment-attempts/:id/confirm",
      status: "500",
    })
    await Sentry.flush(2_000)

    expect(sent[0]!.tags).toEqual({
      method: "POST",
      route: "/store/payment-attempts/:id/confirm",
      status: "500",
    })
    expect(sent[0]!.exception?.values?.[0]).toMatchObject({
      type: "TypeError",
      value: "Cannot read properties of undefined (reading 'id')",
    })
    expect(sent[0]!.request).toBeUndefined()
    expect(sent[0]!.user).toBeUndefined()
  })

  it("sends the error scrubbed: no email, phone or order-link token in its words", async () => {
    captureError(
      new Error(
        `duplicate key: Key (email)=(asha@example.com) for 9876543210 at /store/order-links/${TOKEN}`
      ),
      { method: "GET", route: "/store/order-links/:token", status: "500" }
    )
    await Sentry.flush(2_000)

    expect(sent[0]!.exception?.values?.[0]?.value).toBe(
      "duplicate key: Key (email)=([email]) for [phone] at /store/order-links/[token]"
    )
  })

  it("sends the storefront's order link, which the order emails carry, as /order/[token]", async () => {
    captureError(
      new Error(`notification failed: {"order_link":"https://artisankatha.com/order/${TOKEN}"}`),
      { method: "POST", route: "/admin/orders/:id/fulfillments", status: "500" }
    )
    await Sentry.flush(2_000)

    expect(sent[0]!.exception?.values?.[0]?.value).toBe(
      'notification failed: {"order_link":"https://artisankatha.com/order/[token]"}'
    )
    expect(JSON.stringify(sent[0])).not.toContain(TOKEN)
  })
})
