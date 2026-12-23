import { setSourceMapsSupport } from "node:module"

import { sentryServerOptions, type SentryRuntime } from "@artisankatha/shared"
import * as Sentry from "@sentry/node"

import { config } from "../config/env"

// Sentry on the backend (ADR 0150), and the one file that imports its SDK. It starts with the
// options both servers share (packages/shared/src/sentry.ts), from this app's SENTRY_DSN, which
// production needs. Without one nothing starts, and a capture sends nothing. `medusa start` starts
// it before it loads the app (instrumentation.ts). A script starts it at its first report, and often
// ends before the report has gone: its operator reads the terminal.

/** The options the backend's Sentry starts with, for a test that starts one which keeps its events. */
export function sentryOptions(runtime: SentryRuntime): Sentry.NodeOptions {
  return sentryServerOptions(runtime, Sentry)
}

/**
 * Starts Sentry, once in a process, when the settings have a DSN. From here on Node.js also reads
 * the map that medusa build writes into each of the store's own files as it loads one, so an
 * error's stack names the file and the line as they are written.
 */
export function startSentry(): void {
  if (Sentry.getClient() || config.phase !== "run" || !config.sentryDsn) return
  setSourceMapsSupport(true, { nodeModules: false, generatedCode: false })
  const { sentryDsn: dsn, appEnv: environment, release } = config
  Sentry.init(sentryOptions({ dsn, environment, release }))
}

/**
 * Sends an error to Sentry under fixed tags: a label, ids, a route's pattern, a status. Never a
 * path or a shopper's words. Sentry makes one issue of what has one stack. `issue` names one instead,
 * for errors that are to stay apart though the same line reports them.
 */
export function captureError(
  error: unknown,
  tags: Readonly<Record<string, string>>,
  issue?: readonly string[]
): void {
  startSentry()
  Sentry.captureException(asError(error, tags.label), {
    tags,
    ...(issue && { fingerprint: [...issue] }),
  })
}

/** Waits until every report has gone, 10 seconds at most: whether they all went. For a script. */
export function reportsSent(): Promise<boolean> {
  return Sentry.flush(10_000)
}

/**
 * The thrown value as an error Sentry can name. A workflow rejects with a plain copy of its error,
 * stack and cause and all, and with the SDK's own mark on one it has sent already, so the whole copy
 * is kept: Sentry reads the line that failed, and sends nothing twice. A sentence of the store's own
 * goes under its label.
 */
function asError(thrown: unknown, label = "Error"): Error {
  if (thrown instanceof Error) return thrown
  const copy = typeof thrown === "string" ? { message: thrown } : (thrown ?? {})
  const { name = label, message = "No words" } = copy as { name?: string; message?: string }
  return Object.assign(new Error(message), copy, { name, message })
}
