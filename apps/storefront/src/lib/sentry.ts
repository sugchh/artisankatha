import { setSourceMapsSupport } from "node:module"

import { sentryServerOptions, type SentryRuntime } from "@artisankatha/shared"
import * as Sentry from "@sentry/nextjs"

// Sentry on the storefront's server, and nowhere else (ADR 0150). There is no client file and no
// withSentryConfig, so a shopper's browser gets none of the SDK. instrumentation.ts and report.ts
// load this file only when the settings have a DSN, so a server without one never loads the SDK
// either.

/**
 * Starts the storefront server's Sentry. From here on Node.js also reads the map beside each of the
 * store's own files as it loads one (next.config.ts), so an error's stack names the file and the
 * line as they are written, and not a place in a file that next build shortened.
 */
export function startSentry(runtime: SentryRuntime): void {
  setSourceMapsSupport(true, { nodeModules: false, generatedCode: false })
  Sentry.init(sentryServerOptions(runtime, Sentry))
}

export { captureException, captureRequestError } from "@sentry/nextjs"
