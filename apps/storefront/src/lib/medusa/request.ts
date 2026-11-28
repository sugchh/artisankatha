import "server-only"

import type { ZodType } from "zod"

import { medusa } from "@/lib/medusa/sdk"

/**
 * How long a read waits for Medusa's answer (ADR 0032). A backend that accepts the connection and
 * then says nothing would otherwise hold the page for undici's five minutes. Ten seconds leaves
 * room for a cold backend's first reads. A write takes no deadline: Medusa would go on with it
 * while the shopper read that it failed.
 */
export const READ_DEADLINE_MS = 10_000

/** A read's query: each value goes into the address as `name=value`. */
export type StoreQuery = Readonly<Record<string, string | number | undefined>>

/**
 * GETs a Store API route through the SDK within the deadline, and gives the answer only when it
 * fits the schema. A late answer rejects with a `TimeoutError`, and an answer of another shape
 * with a `ZodError`. Either one reaches the page's error boundary.
 */
export async function readStore<T>(
  schema: ZodType<T>,
  path: string,
  query?: StoreQuery,
  headers?: Readonly<Record<string, string>>
): Promise<T> {
  // The SDK's own methods, such as store.product.list, call this same fetch, but take no signal.
  const answer: unknown = await medusa().client.fetch(path, {
    query,
    headers: headers && { ...headers },
    signal: AbortSignal.timeout(READ_DEADLINE_MS),
  })
  return schema.parse(answer)
}
