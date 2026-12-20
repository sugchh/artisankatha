import type { Instrumentation } from "next"

// Next.js runs register once as a server starts (next dev, next start), and never during next
// build. Reading the settings here stops a start that has a missing or wrong value, and the refusal
// lists each one (ADR 0018). Then it starts Sentry, when the settings have a DSN. Next.js calls
// onRequestError with each error it meets while it draws a page or runs a route or a Server Action,
// and with a DSN the error goes to Sentry (ADR 0150).
//
// The imports sit inside the functions, as Next.js's guide asks. Next.js also compiles this file for
// its edge runtime, which the store never uses and where Sentry's Node.js parts don't exist, so both
// functions skip it.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { sentryRuntime } = await import("./lib/env")
  const runtime = sentryRuntime()
  if (!runtime) return
  const { startSentry } = await import("./lib/sentry")
  startSentry(runtime)
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { sentryRuntime } = await import("./lib/env")
  if (!sentryRuntime()) return
  const { shownError } = await import("./lib/hidden-errors")
  const { captureRequestError } = await import("./lib/sentry")
  captureRequestError(shownError(error), request, context)
}
