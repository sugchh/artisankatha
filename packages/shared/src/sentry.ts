import type { AppEnv } from "./env"
import { RESET_LINK_PATH } from "./contracts/password"

// How both servers start Sentry (ADR 0150): one set of options, so the backend and the storefront
// report alike. Errors only: what each app reports, an error's causes, and a crash of the process. No
// tracing, and nothing about the shopper or the request, which the SDK would collect by default.
// Every event passes one scrubber before it leaves the server, since an error's own words can quote
// what a shopper typed, and an address can carry a link's token.

/** The words that make a key personal: the key goes, with everything under it. */
const PERSONAL_WORDS = new Set([
  "address",
  "addresses",
  "email",
  "emails",
  "phone",
  "phones",
  "mobile",
  "pin",
  "pincode",
  "postcode",
  "postal",
  "zip",
])

// A database error's message is its query with every value written in, " - ", then what went wrong.
// A new address's query holds the shopper's name and street, which no other rule here knows.
// It goes whole, up to the last " - ".
const QUERY =
  /\b(?:(?:insert into|delete from|update|with)\s+"|select\s+(?:distinct\s+|count)?["(*])(?:[\s\S]* - |[\s\S]*)/gi
// The order link's token is two base64url parts (the backend's lib/order-link.ts), in the
// storefront's address and in the backend's. The password link's token is a JWT, three parts. Each
// last part is a long signature, where a file of the store's own, such as order/pending-page.tsx in
// an error's stack, ends in a short one.
const ORDER_TOKEN = /(\/order\/|\/order-links\/)[\w-]+\.[\w-]{10,}/g
const RESET_TOKEN = new RegExp(`(${RESET_LINK_PATH}/)[\\w-]+\\.[\\w-]+\\.[\\w-]{10,}`, "g")
// An email in any script, as the store takes one, up to the marks that end it in a sentence. Each
// part is no longer than an email's may be, so a long address with no @ in it costs no time.
const EMAIL = /[^\s@"'()<>,;:/]{1,64}@[^\s@"'()<>,;:/]{1,255}\.[^\s@"'()<>,;:/.]{2,}/g
// A shopper's session, which is a JWT, and the user and password in a database's address.
const SESSION = /\beyJ[\w-]{8,}\.[\w-]+\.[\w-]+/g
const CREDENTIALS = /(:\/\/)[^\s/@:]*:[^\s/@]+@/g
// An Indian mobile number as anyone writes it, +91 98300 12345 as the store's pages do, standing
// alone: never ten digits in the middle of an id, a hash or a longer number.
const MOBILE = /(?<![A-Za-z0-9+])(?:\+?91[-\s]?|0)?[6-9]\d{4}[-\s]?\d{5}(?![A-Za-z0-9])/g

/** A parcel's number, which the operator looks up, and which can have a mobile number's ten digits. */
const PARCEL = "awb"

/** A copy of a Sentry event or breadcrumb with no personal key, and with its strings scrubbed. */
export function scrubForSentry<T>(value: T): T {
  return scrub(value) as T
}

function scrub(value: unknown): unknown {
  if (typeof value === "string") return scrubString(value)
  if (Array.isArray(value)) return value.map(scrub)
  if (!isPlainObject(value)) return value
  const kept: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (!isPersonalKey(key)) kept[key] = key === PARCEL ? child : scrub(child)
  }
  return kept
}

function scrubString(value: string): string {
  return value
    .replace(QUERY, "[query] - ")
    .replace(ORDER_TOKEN, "$1[token]")
    .replace(RESET_TOKEN, "$1[token]")
    .replace(SESSION, "[token]")
    .replace(CREDENTIALS, "$1[password]@")
    .replace(EMAIL, "[email]")
    .replace(MOBILE, "[phone]")
}

// shipping_address, billingAddress, address_1 and ip_address are personal. pinned and shipping
// aren't.
function isPersonalKey(key: string): boolean {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => PERSONAL_WORDS.has(word))
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * The most events of one kind a server sends in an hour. Sentry's free plan takes 5,000 errors a
 * month and drops the rest, and each page drawn while the backend is away fails more than once, so
 * one bad night could leave the store unwatched until the next month. Twelve still sets off the
 * alert for an issue that passes ten in an hour.
 */
export const EVENTS_AN_HOUR = 12
/**
 * The most events with no label a server sends in a day: a page's or a route's own error, which a
 * stranger can set off at will with a request no page sends. The failures the operator must hear of
 * have a label, and keep their own count, so nobody can use up the month before them.
 */
export const UNLABELLED_A_DAY = 60
const HOUR_MS = 3_600_000

/** What the limits read of an event: what kind of failure it is. */
type Kind = Readonly<{
  tags?: Readonly<Record<string, unknown>>
  transaction?: string
  exception?: Readonly<{ values?: readonly Readonly<{ type?: string }>[] }>
}>

/** Counts by name, from nothing at the start of each hour or day by the clock. */
function counter(periodMs: number): (name: string) => number {
  let period = 0
  let counts = new Map<string, number>()
  return (name) => {
    const current = Math.floor(Date.now() / periodMs)
    if (current !== period) {
      period = current
      counts = new Map()
    }
    const count = (counts.get(name) ?? 0) + 1
    counts.set(name, count)
    return count
  }
}

/** Whether one more event of this kind may go now. */
function limits(): (event: Kind) => boolean {
  const thisHour = counter(HOUR_MS)
  const today = counter(24 * HOUR_MS)
  return ({ tags, transaction, exception }) => {
    const type = exception?.values?.at(-1)?.type
    const kind = [tags?.label, tags?.route, transaction, type].join(" ")
    if (thisHour(kind) > EVENTS_AN_HOUR) return false
    return tags?.label !== undefined || today("no label") <= UNLABELLED_A_DAY
  }
}

/** What a server's Sentry starts with: its project's DSN, the APP_ENV and the image's commit. */
export type SentryRuntime = Readonly<{
  dsn: string
  environment: AppEnv
  release: string | undefined
}>

/**
 * The integrations each server's SDK gives (`@sentry/node`, `@sentry/nextjs`), so this package
 * says which ones run and needs neither SDK.
 */
type SentryServerIntegrations<Integration> = Readonly<{
  linkedErrorsIntegration: () => Integration
  onUncaughtExceptionIntegration: () => Integration
  onUnhandledRejectionIntegration: (options: { mode: "none" }) => Integration
}>

/** The options both servers start Sentry with. */
export function sentryServerOptions<Integration>(
  runtime: SentryRuntime,
  sdk: SentryServerIntegrations<Integration>
) {
  const mayGo = limits()
  return {
    dsn: runtime.dsn,
    environment: runtime.environment,
    release: runtime.release,
    defaultIntegrations: false as const,
    // Medusa and Next.js log an uncaught exception or an unhandled rejection and keep running, and
    // Sentry changes neither: `none` only watches a rejection. Of uncaught exceptions the SDK
    // reports a process's first alone.
    integrations: [
      sdk.linkedErrorsIntegration(),
      sdk.onUncaughtExceptionIntegration(),
      sdk.onUnhandledRejectionIntegration({ mode: "none" }),
    ],
    enableOpenTelemetrySetup: false,
    enableRuntimeChannelInjection: false,
    // Each of these is on by default in version 11 of the SDK.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [] as [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    beforeSend<Event extends Kind & { extra?: unknown }>(event: Event): Event | null {
      if (!mayGo(event)) return null
      const scrubbed = scrubForSentry(event)
      // The SDK puts a rejected object here whole. Neither app sets one, so nothing of it goes.
      delete scrubbed.extra
      return scrubbed
    },
    beforeBreadcrumb: scrubForSentry,
  }
}
