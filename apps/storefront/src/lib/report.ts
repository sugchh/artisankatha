import { FetchError } from "@medusajs/js-sdk"

// Where a failure goes that the storefront catches and survives, such as the header's read of the
// bag. One log line: a fixed label, the error's name and Medusa's status. Never the error's words,
// which can quote what a shopper typed. The old store also sends the failure to Sentry; that half
// comes with the slice that brings Sentry.

/** Logs a caught failure by its label, the error's name and Medusa's status alone. */
export function reportFailure(label: string, error: unknown): void {
  const status = error instanceof FetchError ? error.status : undefined
  console.error(label, { name: error instanceof Error ? error.name : typeof error, status })
}
