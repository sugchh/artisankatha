import "server-only"

import { errorCodeOf, type ErrorCode } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import type { ZodType } from "zod"

import { medusa } from "@/lib/medusa/sdk"

/**
 * How long a read waits for Medusa's answer (ADR 0032). A backend that accepts the connection and
 * then says nothing would otherwise hold the page for undici's five minutes. Ten seconds leaves
 * room for a cold backend's first reads. A write takes no deadline: Medusa would go on with it
 * while the shopper read that it failed.
 */
export const READ_DEADLINE_MS = 10_000

/** A read's query: each value goes into the address as `name=value`, and a list as `name[0]=value`. */
export type StoreQuery = Readonly<Record<string, string | number | readonly string[] | undefined>>

/** A Store API path that `storePath` built. A plain string isn't one, so no path skips the check. */
export type StorePath = string & { readonly __brand: "StorePath" }

// A Medusa id: a prefix in small letters, "_", then 26 capital letters and digits.
const MEDUSA_ID = /^[a-z]+_[0-9A-Z]{26}$/

/**
 * A Store API path from a template, such as storePath`/store/carts/${id}` (ADR 0034). Each value
 * must have the shape of a Medusa id, so none can bring a "/", a "?" or a ".." into the path.
 */
export function storePath(parts: TemplateStringsArray, ...ids: readonly string[]): StorePath {
  if (!ids.every((id) => MEDUSA_ID.test(id))) throw new Error("storePath takes Medusa ids only")
  return String.raw(parts, ...ids) as StorePath
}

/**
 * GETs a Store API route through the SDK within the deadline, and gives the answer only when it
 * fits the schema. A late answer rejects with a `TimeoutError`, and an answer of another shape
 * with a `ZodError`. Either one reaches the page's error boundary.
 */
export async function readStore<T>(
  schema: ZodType<T>,
  path: StorePath,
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

/** Whether a read failed because Medusa has no such thing, such as a cart it no longer keeps. */
export function isNotFound(error: unknown): boolean {
  return error instanceof FetchError && error.status === 404
}

/** Whether a read failed because Medusa no longer accepts the shopper's token. */
export function isUnauthorized(error: unknown): boolean {
  return error instanceof FetchError && error.status === 401
}

/**
 * The shared code of a refused request, such as `insufficient_inventory`, or undefined for any
 * other failure (ADR 0075). The SDK's error keeps the answer's status and message and drops its
 * code. The backend answers every coded refusal with the shared words, so the two name the code.
 */
export function refusalCode(error: unknown): ErrorCode | undefined {
  return error instanceof FetchError && error.status !== undefined
    ? errorCodeOf(error.status, error.message)
    : undefined
}
