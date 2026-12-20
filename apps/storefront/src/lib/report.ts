import { FetchError } from "@medusajs/js-sdk"

import { sentryRuntime } from "./env"
import { shownError } from "./hidden-errors"

// Where a failure goes that the storefront catches and survives, such as the header's read of the
// bag. One log line: a fixed label, the error's name and Medusa's status, never the error's words,
// which can quote what a shopper typed. And, when the settings have a DSN, one error in Sentry under
// the same label and status, through the shared scrubber (ADR 0150). The page never waits for it,
// and a Sentry that fails changes nothing.

/** Logs a caught failure by its label, and raises it in Sentry under the same label. */
export function reportFailure(label: string, caught: unknown): void {
  const error = shownError(caught)
  const status = error instanceof FetchError ? error.status : undefined
  console.error(label, { name: error instanceof Error ? error.name : typeof error, status })
  captureFailure(label, status, error).catch(() => {})
}

async function captureFailure(label: string, status: number | undefined, error: unknown) {
  if (!sentryRuntime()) return
  const { captureException } = await import("./sentry")
  captureException(error, { tags: { label, ...(status && { status: String(status) }) } })
}
