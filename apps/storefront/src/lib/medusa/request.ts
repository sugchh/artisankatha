import "server-only"

import { isIP } from "node:net"

import {
  CLIENT_IP_HEADER,
  UNKNOWN_CLIENT_IP,
  errorCodeOf,
  isIndianPin,
  isProductHandle,
  type ErrorCode,
} from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { headers } from "next/headers"
import type { ZodType } from "zod"

import { keepError } from "@/lib/hidden-errors"
import { medusa } from "@/lib/medusa/sdk"
import { isOrderLinkToken } from "@/lib/order"

/**
 * How long a read waits for Medusa's answer (ADR 0032). A backend that accepts the connection and
 * then says nothing would otherwise hold the page for undici's five minutes. Ten seconds leaves
 * room for a cold backend's first reads. A write takes no deadline: Medusa would go on with it
 * while the shopper read that it failed.
 */
export const READ_DEADLINE_MS = 10_000

/**
 * How long a page that opens waits for an answer it can do without. The bag's page and the checkout
 * wait so for the backend to bring the bag up to date, and then show it as it stands (ADR 0194): the
 * backend itself waits a second at the most for a bag that something else has, and beside that for
 * Razorpay to say whether it is paid for (ADR 0196). Reset waits so to hear what became of its link,
 * and then shows its form (ADR 0215). So no page is slow or fails for it.
 */
export const OPENING_DEADLINE_MS = 1_500

/** A read's query: each value goes into the address as `name=value`, and a list as `name[0]=value`. */
export type StoreQuery = Readonly<Record<string, string | number | readonly string[] | undefined>>

/** A Store API path that `storePath` built. A plain string isn't one, so no path skips the check. */
export type StorePath = string & { readonly __brand: "StorePath" }

// A Medusa id: a prefix in small letters, "_", then 26 capital letters and digits.
const MEDUSA_ID = /^[a-z]+_[0-9A-Z]{26}$/

/** Whether a value has the shape of a Medusa id, and of the given kind when one is named ("pa"). */
export function isMedusaId(value: string, prefix?: string): boolean {
  return MEDUSA_ID.test(value) && (prefix === undefined || value.startsWith(`${prefix}_`))
}

/**
 * A Store API path from a template, such as storePath`/store/carts/${id}` (ADR 0034). Each value
 * must have the shape of a Medusa id, so none can bring a "/", a "?" or a ".." into the path.
 */
export function storePath(parts: TemplateStringsArray, ...ids: readonly string[]): StorePath {
  if (!ids.every((id) => isMedusaId(id))) throw new Error("storePath takes Medusa ids only")
  return String.raw(parts, ...ids) as StorePath
}

/**
 * The catalogue's product route for a piece's handle (ADR 0114). The handle must keep the shared
 * rule, lower-case letters, digits and hyphens, so it can't bring a "/", a "?" or a ".." into the
 * path either.
 */
export function productPath(handle: string): StorePath {
  if (!isProductHandle(handle)) throw new Error("productPath takes a piece's handle only")
  return `/store/catalog/products/${handle}` as StorePath
}

/**
 * The delivery check's route for a PIN code. The PIN code must be one, six digits that don't start
 * with 0, so a shopper's typing can't change the route it asks either.
 */
export function pincodePath(pincode: string): StorePath {
  if (!isIndianPin(pincode)) throw new Error("pincodePath takes a PIN code only")
  return `/store/pincodes/${pincode}` as StorePath
}

/**
 * The order link's route for a token, or its invoice's (ADR 0145). The token must have the shape
 * of one, so the text from an email's link or a cookie can't change the route that the read asks.
 */
export function orderLinkPath(token: string, part: "order" | "invoice" = "order"): StorePath {
  if (!isOrderLinkToken(token)) throw new Error("orderLinkPath takes an order link's token only")
  const path = `/store/order-links/${token}`
  return (part === "invoice" ? `${path}/invoice` : path) as StorePath
}

/**
 * GETs a Store API route through the SDK within the deadline, and gives the answer only when it
 * fits the schema. A late answer rejects with a `TimeoutError`, and an answer of another shape
 * with a `ZodError`. Either one reaches the page's error boundary. Each is kept for its report,
 * since Next.js hides an error from a caller outside the cache (lib/hidden-errors.ts).
 */
export async function readStore<T>(
  schema: ZodType<T>,
  path: StorePath,
  query?: StoreQuery,
  headers?: Readonly<Record<string, string>>
): Promise<T> {
  return askStore(schema, path, READ_DEADLINE_MS, { query, headers })
}

/**
 * POSTs to a Store API route that brings something up to date as its page opens, within that page's short
 * deadline, and gives what the route answers, read as `readStore` reads it.
 */
export async function openStore<T>(
  schema: ZodType<T>,
  path: StorePath,
  query?: StoreQuery,
  headers?: Readonly<Record<string, string>>
): Promise<T> {
  return askStore(schema, path, OPENING_DEADLINE_MS, { method: "POST", query, headers })
}

async function askStore<T>(
  schema: ZodType<T>,
  path: StorePath,
  deadlineMs: number,
  {
    headers,
    ...ask
  }: Readonly<{ method?: "POST"; query?: StoreQuery; headers?: Readonly<Record<string, string>> }>
): Promise<T> {
  try {
    // The SDK's own methods, such as store.product.list, call this same fetch, but take no signal.
    const answer: unknown = await medusa().client.fetch(path, {
      ...ask,
      headers: headers && { ...headers },
      signal: AbortSignal.timeout(deadlineMs),
    })
    return schema.parse(answer)
  } catch (error) {
    throw keepError(error)
  }
}

/**
 * GETs a Store API route's PDF through the SDK within the deadline, such as an order's invoice
 * (ADR 0140), and hands the answer on with its body unread, for a route handler to stream on. A
 * read that asks for a PDF gets the SDK's raw Response, where one that asks for JSON gets the
 * parsed body. Null for whatever the backend refuses, any 4xx: no such file for this caller. A
 * backend that fails, or a late answer, rejects.
 */
export async function readStorePdf(
  path: StorePath,
  headers?: Readonly<Record<string, string>>
): Promise<Response | null> {
  try {
    return await medusa().client.fetch<Response>(path, {
      headers: { ...headers, accept: "application/pdf" },
      signal: AbortSignal.timeout(READ_DEADLINE_MS),
    })
  } catch (error) {
    if (isRefusal(error)) return null
    throw error
  }
}

/** Whether a read failed because Medusa has no such thing, such as a cart it no longer keeps. */
export function isNotFound(error: unknown): boolean {
  return error instanceof FetchError && error.status === 404
}

/** Whether a call was refused by one of the backend's limits on tries (ADR 0091). */
export function isRateLimited(error: unknown): boolean {
  return error instanceof FetchError && error.status === 429
}

/** Whether a read failed because Medusa no longer accepts the shopper's token. */
export function isUnauthorized(error: unknown): boolean {
  return error instanceof FetchError && error.status === 401
}

/** Whether Medusa answered a call with a refusal, any 4xx, rather than failing to answer it. */
export function isRefusal(error: unknown): boolean {
  const status = error instanceof FetchError ? error.status : undefined
  return status !== undefined && status >= 400 && status < 500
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

/**
 * Whether a refusal is the backend's code, or Medusa's own words on a 401 for the same thing, which
 * Medusa's register route answers before the store's check takes over (ADR 0089).
 */
export function refusedAs(error: unknown, code: ErrorCode, medusaWords: string): boolean {
  if (refusalCode(error) === code) return true
  return isUnauthorized(error) && error instanceof FetchError && error.message === medusaWords
}

/** The header the edge sets with the shopper's address. It drops every other address header. */
export const EDGE_IP_HEADER = "x-ak-edge-ip"

/**
 * The shopper's address, for a call whose limit counts each shopper apart (ADR 0091): the edge's
 * header forwarded under x-ak-client-ip, or `unknown` without an edge, as on your Mac, or for a
 * value that is no address. Request time only.
 */
export async function clientIpHeaders(): Promise<Record<string, string>> {
  const value = (await headers()).get(EDGE_IP_HEADER)?.trim() ?? ""
  return { [CLIENT_IP_HEADER]: isIP(value) ? value : UNKNOWN_CLIENT_IP }
}
