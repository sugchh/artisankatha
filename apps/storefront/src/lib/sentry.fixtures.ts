import type * as SentryModule from "@sentry/nextjs"

// A recording Sentry for the tests: the SDK as it is, except that its init
// adds a transport that keeps each envelope instead of sending it, so a test
// reads an event as Sentry would receive it, with every other option the
// server starts it with. A test mocks `@sentry/nextjs` with it and keeps the
// events in an array it hoists, which outlives the module resets.

export type SentEvent = Readonly<{
  environment?: string
  release?: string
  transaction?: string
  tags?: Record<string, string>
  request?: unknown
  user?: unknown
  contexts?: { nextjs?: Record<string, unknown> }
  exception?: { values?: { type?: string; value?: string }[] }
}>

export function recordingSentry(sentry: typeof SentryModule, sent: SentEvent[]) {
  return {
    // The SDK is CommonJS: its re-exports sit on the namespace's `default`,
    // not among its own keys, so both are spread.
    ...(sentry as unknown as { default: object }).default,
    ...sentry,
    init: (options: Parameters<typeof sentry.init>[0]) =>
      sentry.init({
        ...options,
        transport: (transportOptions: Parameters<typeof sentry.createTransport>[0]) =>
          sentry.createTransport(transportOptions, async (request) => {
            sent.push(...eventsOf(request.body))
            return {}
          }),
      }),
  }
}

function eventsOf(body: string | Uint8Array): SentEvent[] {
  const lines = (typeof body === "string" ? body : new TextDecoder().decode(body)).split("\n")
  const events: SentEvent[] = []
  for (let at = 1; at < lines.length - 1; at += 2) {
    const item = JSON.parse(lines[at]) as { type?: string }
    if (item.type === "event") events.push(JSON.parse(lines[at + 1]) as SentEvent)
  }
  return events
}
