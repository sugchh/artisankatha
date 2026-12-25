import * as Sentry from "@sentry/node"

import { sentryOptions } from "../../src/lib/sentry"

// Sentry for the HTTP tests (04 F.9): the booted backend runs in this
// process and reports through the SDK's one client. A suite starts that
// client itself, with a DSN that names nowhere and a transport that sends
// nothing, and reads back every event the backend raised.
//
// The old helper, started with the backend's own options (ADR 0150), so a suite reads an event as
// Sentry would receive it, after the scrubber. The backend starts a client only when there is none.

export type SentryReport = Readonly<{
  label: unknown
  value: string | undefined
  /** A courier failure's status label. */
  courier_status?: unknown
}>

/** The events in one request to Sentry: a header line, then each item's header and body. */
function eventsOf(body: string | Uint8Array): Sentry.ErrorEvent[] {
  const lines = (typeof body === "string" ? body : new TextDecoder().decode(body)).split("\n")
  return lines
    .slice(1)
    .flatMap((line, at, items) =>
      at % 2 === 0 && line && (JSON.parse(line) as { type?: string }).type === "event"
        ? [JSON.parse(items[at + 1]!) as Sentry.ErrorEvent]
        : []
    )
}

export function recordSentry() {
  const events: Sentry.ErrorEvent[] = []
  Sentry.init({
    ...sentryOptions({
      dsn: "https://public@sentry.invalid/1",
      environment: "test",
      release: undefined,
    }),
    transport: (options) =>
      Sentry.createTransport(options, async ({ body }) => {
        events.push(...eventsOf(body))
        return {}
      }),
  })
  return {
    /**
     * The errors raised with this id under the tag, once every pending one has gone. An email that
     * isn't sent names its order `order`.
     */
    async reported(
      id: string,
      tag:
        | "attempt_id"
        | "awb"
        | "order_id"
        | "order"
        | "razorpay_order_id"
        | "customer_id" = "attempt_id"
    ): Promise<SentryReport[]> {
      await Sentry.flush(5_000)
      return events
        .filter((event) => event.tags?.[tag] === id)
        .map((event) => ({
          label: event.tags?.label,
          value: event.exception?.values?.[0]?.value,
          ...(event.tags?.courier_status ? { courier_status: event.tags.courier_status } : {}),
        }))
    },
    close: () => Sentry.close(),
  }
}
