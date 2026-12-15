import type { CourierEstimate } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { Logger } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import type Redis from "ioredis"

import { config } from "../../config/env"
import { redisClient } from "../../lib/redis"

// Shiprocket's API, for the delivery check: the login and its token, the postcode directory and the
// couriers' serviceability, each answer kept in Redis for a while, as Shiprocket's published API
// collection shapes them. The shipment calls come with Create shipment (slice 65). Each attempt
// has 5 seconds; a 408, 429, 5xx or a failed attempt gets one retry, and a 401 a fresh login and
// one repeat. Calls at the same time share one login, and a refused login isn't repeated for 15
// minutes, since Shiprocket blocks an API user after too many failed ones. A log line carries a
// fixed label alone: never the credentials, a PIN code or the address. A 404, in the status or
// inside a 200's body, or an empty list of couriers, is Shiprocket's no. Any other refusal, a 2xx
// with nothing to read, or a cache that fails is no answer, so neither a bad day at Shiprocket nor
// a Redis outage ever says the store doesn't deliver somewhere.

/** Shiprocket's API. The tests give the client another address. */
export const SHIPROCKET_API = "https://apiv2.shiprocket.in/v1/external"

type ShiprocketErrorKind = "unavailable" | "unauthenticated"

/** Shiprocket couldn't be used: it was down after the retry, or it refused the credentials. */
export class ShiprocketError extends Error {
  constructor(
    readonly kind: ShiprocketErrorKind,
    message: string
  ) {
    super(message)
    this.name = "ShiprocketError"
  }
}

/** A text kept under a key that expires: Redis in the store, a map in the tests. */
export interface TtlCache {
  get(key: string): Promise<string | null>
  set(key: string, value: string, ttlSeconds: number): Promise<void>
}

export type ShiprocketClientDeps = Readonly<{
  /** The API's root without a trailing slash: Shiprocket's, or the tests' fake. */
  baseUrl: string
  email: string
  password: string
  cache: TtlCache
  logger: Pick<Logger, "warn">
  fetch?: typeof fetch
  timeoutMs?: number
}>

const PostcodeDetails = z.object({ state: z.string(), district: z.string() })
export type PostcodeDetails = z.infer<typeof PostcodeDetails>

export type ServiceabilityQuery = Readonly<{
  pickupPin: string
  deliveryPin: string
  weightKg: number
}>

const Estimate = z.object({
  minDays: z.int(),
  maxDays: z.int(),
}) satisfies z.ZodType<CourierEstimate>
const Serviceability = z.discriminatedUnion("serviceable", [
  z.object({ serviceable: z.literal(false) }),
  z.object({ serviceable: z.literal(true), codAvailable: z.boolean(), etd: Estimate.nullable() }),
])
/** Whether a courier serves the PIN code, and if so whether one collects cash and their estimates. */
export type Serviceability = z.infer<typeof Serviceability>

/** What the delivery check asks Shiprocket. */
export interface ShiprocketLookups {
  /** The state and district of a PIN code, or null when the directory doesn't know it. */
  postcode(pin: string): Promise<PostcodeDetails | null>
  /** Every courier from the pickup PIN to the delivery PIN, read for cash and their estimates. */
  serviceability(query: ServiceabilityQuery): Promise<Serviceability>
}

// The token lasts 240 hours. It is kept for nine days, then fetched again, or at once on a 401. A
// PIN code's place changes rarely, and the couriers' answers within a day. A PIN code the
// directory doesn't know is kept for a day, so made-up PIN codes don't reach Shiprocket each time.
export const SHIPROCKET_CACHE = {
  token: { key: "shiprocket:token", ttlSeconds: 9 * 24 * 3600 },
  postcodeTtlSeconds: 30 * 24 * 3600,
  unknownPostcodeTtlSeconds: 24 * 3600,
  serviceabilityTtlSeconds: 6 * 3600,
} as const

export function postcodeCacheKey(pin: string): string {
  return `shiprocket:postcode:${pin}`
}

export function serviceabilityCacheKey(query: ServiceabilityQuery): string {
  return `shiprocket:serviceability:${query.pickupPin}:${query.deliveryPin}:${query.weightKg}`
}

// What the store reads of Shiprocket's answers.
const LoginAnswer = z.object({ token: z.string().min(1) })
const PostcodeAnswer = z.object({
  success: z.literal(true),
  postcode_details: z.object({ state: z.string(), city: z.string() }),
})
const CourierList = z.object({
  data: z.object({ available_courier_companies: z.array(z.unknown()) }),
})
// One courier of the list: whether it collects cash, and its estimate in days, which Shiprocket
// sends as a number or as text. A courier that says neither collects nothing and states nothing.
const Courier = z.object({
  cod: z.coerce.number().catch(0),
  estimated_delivery_days: z.coerce.string().catch(""),
})

// A PIN code no courier serves: the live API answers 200, with the 404 in its body.
const NoCourier = z.object({ status: z.literal(404) })
// A PIN code the directory doesn't know: the live API answers 500, and its collection shows a 403.
const UnknownPostcode = z.object({ message: z.string().regex(/not found for/i) })

const DEFAULT_TIMEOUT_MS = 5_000
const RETRY_STATUSES = new Set([408, 429])
const REFUSED_LOGIN_MS = 15 * 60_000

type Call = "login" | "postcode" | "serviceability"
type Reply = Readonly<{ status: number; body: unknown }>

export function createShiprocketClient(deps: ShiprocketClientDeps): ShiprocketLookups {
  const doFetch = deps.fetch ?? fetch
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
  // The login under way, and until when a refused one is left alone. Both stay in this process's
  // memory, not in Redis: the email and password are read at start, so a restart with the right
  // ones logs in at once.
  let loginUnderWay: Promise<string> | undefined
  let refusedUntil = 0

  /** A fixed label for the log, never a value: the call or the cache, and what befell it. */
  const warn = (call: Call | "cache", what: string) =>
    deps.logger.warn(`shiprocket ${call} ${what}`)

  const unavailable = (call: Call, status: number | "failure"): ShiprocketError => {
    warn(call, `unavailable ${status}`)
    return new ShiprocketError("unavailable", `the courier API is unavailable (${call})`)
  }

  /** A kept text, or null when there is none or Redis fails. */
  const cached = (key: string): Promise<string | null> =>
    deps.cache.get(key).catch(() => {
      warn("cache", "read failed")
      return null
    })

  /**
   * A kept answer, or undefined when there is none or it no longer reads, as after a change of
   * shape.
   */
  async function cachedAnswer<T>(key: string, schema: z.ZodType<T>): Promise<T | undefined> {
    const text = await cached(key)
    const parsed = text === null ? undefined : schema.safeParse(parseJson(text))
    return parsed?.success ? parsed.data : undefined
  }

  const remember = (key: string, value: string, ttlSeconds: number): Promise<void> =>
    deps.cache.set(key, value, ttlSeconds).catch(() => warn("cache", "write failed"))

  /**
   * One request: an answer, or nothing after a failed network or the timeout, as for a 5xx. A
   * redirect fails it too, so the login's body is never sent on to another address.
   */
  async function fetchOnce(call: Call, url: URL, init: RequestInit): Promise<Reply | undefined> {
    const signal = AbortSignal.timeout(timeoutMs)
    const response = await doFetch(url, { ...init, redirect: "error", signal }).catch(() => {
      warn(call, "network failure")
      return undefined
    })
    if (!response) return undefined
    return { status: response.status, body: await response.json().catch(() => undefined) }
  }

  const transient = (call: Call, reply: Reply | undefined) =>
    reply === undefined ||
    ((reply.status >= 500 || RETRY_STATUSES.has(reply.status)) && !isUnknownPostcode(call, reply))
  const outcome = (reply: Reply | undefined) => reply?.status ?? "failure"

  /** A request with its one retry: the answer, or `unavailable`. */
  async function send(call: Call, url: URL, init: RequestInit): Promise<Reply> {
    let reply = await fetchOnce(call, url, init)
    if (transient(call, reply)) {
      warn(call, `retry after ${outcome(reply)}`)
      reply = await fetchOnce(call, url, init)
    }
    if (reply === undefined || transient(call, reply)) throw unavailable(call, outcome(reply))
    return reply
  }

  const credentialsRefused = () =>
    new ShiprocketError("unauthenticated", "the courier API refused the credentials")

  async function login(): Promise<string> {
    const { status, body } = await send("login", new URL(`${deps.baseUrl}/auth/login`), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: deps.email, password: deps.password }),
    })
    const answer = LoginAnswer.safeParse(body)
    if (status >= 400 || !answer.success) {
      warn("login", `refused ${status}`)
      refusedUntil = Date.now() + REFUSED_LOGIN_MS
      throw credentialsRefused()
    }
    const { token } = answer.data
    await remember(SHIPROCKET_CACHE.token.key, token, SHIPROCKET_CACHE.token.ttlSeconds)
    return token
  }

  /**
   * A fresh token, from one login for every call that needs one at the same time. For 15 minutes
   * after a refused login, the same refusal without a request or another line in the log.
   */
  async function freshToken(): Promise<string> {
    if (Date.now() < refusedUntil) throw credentialsRefused()
    loginUnderWay ??= login().finally(() => {
      loginUnderWay = undefined
    })
    return loginUnderWay
  }

  /**
   * A lookup with the kept token, or a fresh login, and on a 401 a fresh login and one repeat. A
   * 404, or the directory's words for a PIN code it doesn't know, is an answer the caller reads; any
   * other refusal is `unavailable`.
   */
  async function get(call: Call, path: string, params: Record<string, string>): Promise<Reply> {
    const url = new URL(`${deps.baseUrl}${path}`)
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
    const request = (token: string) =>
      send(call, url, { method: "GET", headers: { authorization: `Bearer ${token}` } })

    const token = (await cached(SHIPROCKET_CACHE.token.key)) ?? (await freshToken())
    let reply = await request(token)
    if (reply.status === 401) {
      reply = await request(await freshToken())
      if (reply.status === 401) {
        warn(call, "unauthenticated after refresh")
        throw new ShiprocketError("unauthenticated", "the courier API refused the fresh token")
      }
    }
    if (reply.status < 300 || reply.status === 404 || isUnknownPostcode(call, reply)) return reply
    throw unavailable(call, reply.status)
  }

  return {
    async postcode(pin) {
      const key = postcodeCacheKey(pin)
      const hit = await cachedAnswer(key, PostcodeDetails.nullable())
      if (hit !== undefined) return hit

      const reply = await get("postcode", "/open/postcode/details", { postcode: pin })
      if (reply.status === 404 || isUnknownPostcode("postcode", reply)) {
        await remember(key, JSON.stringify(null), SHIPROCKET_CACHE.unknownPostcodeTtlSeconds)
        return null
      }
      const answer = PostcodeAnswer.safeParse(reply.body)
      if (!answer.success) return null
      const { state, city } = answer.data.postcode_details
      const details: PostcodeDetails = { state, district: city }
      await remember(key, JSON.stringify(details), SHIPROCKET_CACHE.postcodeTtlSeconds)
      return details
    },

    async serviceability(query) {
      const key = serviceabilityCacheKey(query)
      const hit = await cachedAnswer(key, Serviceability)
      if (hit !== undefined) return hit

      // Every courier, cash or not (cod 0), each with its own cash flag, so that served and served
      // with cash on delivery are read from one answer.
      const { status, body } = await get("serviceability", "/courier/serviceability/", {
        pickup_postcode: query.pickupPin,
        delivery_postcode: query.deliveryPin,
        cod: "0",
        weight: String(query.weightKg),
      })
      const answer = readServiceability(status, body)
      if (!answer) throw unavailable("serviceability", status)
      await remember(key, JSON.stringify(answer), SHIPROCKET_CACHE.serviceabilityTtlSeconds)
      return answer
    },
  }
}

/** Whether the directory said it doesn't know the PIN code, which it words as a refusal. */
function isUnknownPostcode(call: Call, { status, body }: Reply): boolean {
  return (
    call === "postcode" &&
    (status === 403 || status === 500) &&
    UnknownPostcode.safeParse(body).success
  )
}

/**
 * Shiprocket's answer about a delivery PIN: a 404, also one inside a 200's body, or a 2xx whose list
 * of couriers is there and empty, is no courier; a list with couriers is read for each one's cash
 * flag and its estimate in days. A 2xx with neither (a body that won't read, a 204, a page served
 * with a 200, a shape the store doesn't know) is no answer.
 */
function readServiceability(status: number, body: unknown): Serviceability | undefined {
  if (status === 404) return { serviceable: false }
  const list = CourierList.safeParse(body)
  if (!list.success) return NoCourier.safeParse(body).success ? { serviceable: false } : undefined
  const couriers = list.data.data.available_courier_companies
  if (couriers.length === 0) return { serviceable: false }

  const rows = couriers.flatMap((courier) => {
    const parsed = Courier.safeParse(courier)
    return parsed.success ? [parsed.data] : []
  })
  const days = rows.map((courier) => Number.parseInt(courier.estimated_delivery_days, 10))
  const stated = days.filter((value) => Number.isInteger(value) && value >= 0)
  return {
    serviceable: true,
    codAvailable: rows.some((courier) => courier.cod === 1),
    etd: stated.length > 0 ? { minDays: Math.min(...stated), maxDays: Math.max(...stated) } : null,
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Redis's `SET key value EX ttl` and `GET` behind the cache. */
function redisTtlCache(redis: Redis): TtlCache {
  return {
    get: (key) => redis.get(key),
    async set(key, value, ttlSeconds) {
      await redis.set(key, value, "EX", ttlSeconds)
    },
  }
}

// One client for the process, on the store's API user, the shared Redis and Medusa's logger, made
// on first use as the Redis client is. A backend without the API user can't check a PIN code: an
// error to fix in .env, not a courier outage.
let instance: ShiprocketLookups | undefined

export function shiprocketClient(): ShiprocketLookups {
  if (!instance) {
    if (config.phase !== "run" || !config.shiprocket) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "Shiprocket isn't set up: set SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD"
      )
    }
    instance = createShiprocketClient({
      baseUrl: config.shiprocket.apiBaseUrl ?? SHIPROCKET_API,
      email: config.shiprocket.email,
      password: config.shiprocket.password,
      cache: redisTtlCache(redisClient()),
      logger,
    })
  }
  return instance
}
