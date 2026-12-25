import { createHash } from "node:crypto"
import { isIPv6 } from "node:net"

import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type Redis from "ioredis"

import { clientIp } from "./client-ip"
import { now } from "./clock"
import { Refusal } from "./errors"
import { verifyOrderToken } from "./order-link"
import { redisClient } from "./redis"

// The limits on tries, as Redis fixed windows (ADR 0091). Each row counts one subject: the
// shopper's address, a cart, a payment attempt, an email, a customer or an order. A hit adds one to the subject's
// counter, the first hit starts the window, and every hit past the limit is refused until the
// window ends. The ceilings are generous on purpose, since many Indian shoppers share one address
// through their carrier. Register and Sign in count the two account rows; each other row joins
// with its route: the delivery check, the payment attempts, Connect Google and the invoice's two
// downloads.
export const RATE_LIMITS = {
  // The three rows of a payment that count the address have room for the crowd of a busy day behind
  // it (ADR 0210): whoever presses Pay comes to the confirm next, and then to the page that waits.
  // What one shopper may do, their cart's row and their attempt's count.
  "payment_attempt_start:cart": { limit: 10, windowMs: 10 * 60_000 },
  "payment_attempt_start:ip": { limit: 300, windowMs: 10 * 60_000 },
  "payment_attempt_confirm:attempt": { limit: 20, windowMs: 10 * 60_000 },
  "payment_attempt_confirm:ip": { limit: 600, windowMs: 10 * 60_000 },
  // The page that waits for a payment reads its attempt every 3 seconds for a minute, 21 reads
  // (ADR 0138): the row lets about a hundred such pages behind one address in ten minutes.
  "payment_attempt_read:ip": { limit: 2_400, windowMs: 10 * 60_000 },
  "pincode_lookup:ip": { limit: 120, windowMs: 60_000 },
  "sign_in:ip": { limit: 5, windowMs: 15 * 60_000 },
  "sign_in:email": { limit: 5, windowMs: 15 * 60_000 },
  "account_request:ip": { limit: 10, windowMs: 60 * 60_000 },
  "account_request:email": { limit: 10, windowMs: 60 * 60_000 },
  // Every try at an emailed code, right or wrong, for one email, whichever sign-in it registered
  // (ADR 0130): a new Register makes a new sign-in, and so new tries at its code.
  "code_confirm:email": { limit: 10, windowMs: 60 * 60_000 },
  // Connect Google on Your details (ADR 0136), counted as Register's address row counts.
  "google_connect:ip": { limit: 10, windowMs: 60 * 60_000 },
  // Each download of an invoice renders its PDF again (ADR 0140), so each signed-in customer's are
  // counted. The storefront's server forwards no shopper's address on that call.
  "invoice_download:customer": { limit: 20, windowMs: 10 * 60_000 },
  // The same download behind an order link counts the order its token names (ADR 0145), whichever
  // of the order's emails the token came from.
  "invoice_download:order": { limit: 20, windowMs: 10 * 60_000 },
} as const satisfies Record<string, { limit: number; windowMs: number }>

export type RateLimitScope = keyof typeof RATE_LIMITS
type IpScope = Extract<RateLimitScope, `${string}:ip`>
type PathIdScope = Extract<RateLimitScope, `${string}:cart` | `${string}:attempt`>
type CustomerScope = Extract<RateLimitScope, `${string}:customer`>
type OrderScope = Extract<RateLimitScope, `${string}:order`>

/**
 * What the limiter needs from its store: count one hit on a key inside a window, and say how many
 * milliseconds the window has left; read a key's count; and, for a sign-in that worked or a
 * password saved, take hits back or drop a key. Redis is the store below; a test passes one of its
 * own.
 */
export interface RateLimitCounter {
  hit(key: string, windowMs: number): Promise<{ count: number; ttlMs: number }>
  count(key: string): Promise<number>
  unhit(key: string, windowMs: number, hits?: number): Promise<void>
  clear(key: string): Promise<void>
}

export type RateLimitVerdict = { allowed: true } | { allowed: false; retryAfterSeconds: number }

/** A row's key for a subject. The subject is hashed, so Redis never holds an address or an email. */
export function rateLimitKey(scope: RateLimitScope, subject: string): string {
  return `rl:${scope}:${createHash("sha256").update(subject).digest("hex")}`
}

/** Counts one hit for a subject, and says whether the row still allows it. */
export async function checkRateLimit(
  counter: RateLimitCounter,
  scope: RateLimitScope,
  subject: string
): Promise<RateLimitVerdict> {
  const { limit, windowMs } = RATE_LIMITS[scope]
  const { count, ttlMs } = await counter.hit(rateLimitKey(scope, subject), windowMs)
  if (count <= limit) return { allowed: true }
  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)) }
}

/** Counts one hit, and throws `rate_limited` with the seconds left once the limit is spent. */
export async function enforceRateLimit(
  counter: RateLimitCounter,
  scope: RateLimitScope,
  subject: string
): Promise<void> {
  const verdict = await checkRateLimit(counter, scope, subject)
  if (!verdict.allowed) {
    throw new Refusal("rate_limited", { retry_after: verdict.retryAfterSeconds })
  }
}

/**
 * The Redis store, in one round trip that Redis runs as a whole. INCR starts or advances the
 * window. PEXPIRE with NX gives the key its expiry on the first hit only, so a counter never
 * lives without one. PTTL says what is left of the window.
 */
export function redisCounter(redis: Redis): RateLimitCounter {
  return {
    async hit(key, windowMs) {
      const replies = await redis.multi().incr(key).pexpire(key, windowMs, "NX").pttl(key).exec()
      if (!replies) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          "Redis discarded the rate-limit transaction"
        )
      }
      const [count, , ttlMs] = replies.map(([error, reply]) => {
        if (error) throw error
        return Number(reply)
      })
      return { count, ttlMs }
    },
    async count(key) {
      return Number((await redis.get(key)) ?? 0)
    },
    // A window that ended between the hit and its take-back leaves a count below 0. It gets an
    // expiry too, so no key outlives a window.
    async unhit(key, windowMs, hits = 1) {
      await redis.multi().decrby(key, hits).pexpire(key, windowMs, "NX").exec()
    },
    async clear(key) {
      await redis.del(key)
    },
  }
}

/**
 * The subject an address row counts: an IPv4 address as it is, an IPv4 address written as IPv6
 * as the IPv4 address, and any other IPv6 address as its /56 network, however it is spelled. A
 * client can't open a new bucket by moving through the addresses of its own network.
 */
function ipSubject(ip: string): string {
  if (!isIPv6(ip)) return ip
  const groups = ipv6Groups(ip)
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join(".")
  }
  const prefix = [groups[0], groups[1], groups[2], groups[3] & 0xff00]
  return `${prefix.map((group) => group.toString(16)).join(":")}::/56`
}

/** The eight 16-bit groups of a valid IPv6 address: a dotted IPv4 tail read as two groups, `::` filled with zeros. */
function ipv6Groups(ip: string): number[] {
  const hex = ip
    .split("%")[0]
    .replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) =>
      [Number(a) * 256 + Number(b), Number(c) * 256 + Number(d)]
        .map((group) => group.toString(16))
        .join(":")
    )
  const [head, tail] = hex.split("::")
  const parse = (part?: string) => (part ? part.split(":").map((group) => parseInt(group, 16)) : [])
  const left = parse(head)
  const right = parse(tail)
  return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right]
}

type AccountRow = "sign_in" | "account_request"

/**
 * Counts an account request against its row's two buckets, the address and the email, and throws
 * `rate_limited` once either is spent. Every request counts before it is answered, so a burst
 * sent at once can't slip past the count. A sign-in that works is then forgotten (forgetSignIn),
 * so Sign in's row counts failures only.
 */
export async function enforceAccountRateLimits(
  req: Pick<MedusaRequest, "headers">,
  row: AccountRow,
  email: string,
  counter: RateLimitCounter = redisCounter(redisClient())
): Promise<void> {
  await enforceRateLimit(counter, `${row}:ip`, ipSubject(clientIp(req)))
  await enforceRateLimit(counter, `${row}:email`, email)
}

/**
 * A sign-in that worked (ADR 0093): the email's failures are cleared, and the address takes back
 * this one try without losing its failures. A shopper's own sign-ins never reopen an address's
 * guesses at other accounts.
 */
export async function forgetSignIn(
  req: Pick<MedusaRequest, "headers">,
  email: string,
  counter: RateLimitCounter = redisCounter(redisClient())
): Promise<void> {
  await Promise.all([
    counter.clear(rateLimitKey("sign_in:email", email)),
    counter.unhit(
      rateLimitKey("sign_in:ip", ipSubject(clientIp(req))),
      RATE_LIMITS["sign_in:ip"].windowMs
    ),
  ])
}

/**
 * A password saved through its link (ADR 0131): the email's Sign in failures are cleared, and the
 * address that saved it takes back as many of its own as the email had, at most what it holds. A
 * shopper locked out by wrong guesses then signs in with the new password at once, while an address
 * that guessed at other accounts keeps those guesses: saving a password of its own buys it none.
 */
export async function clearSignInLimits(
  req: Pick<MedusaRequest, "headers">,
  email: string,
  counter: RateLimitCounter = redisCounter(redisClient())
): Promise<void> {
  const emailKey = rateLimitKey("sign_in:email", email)
  const ipKey = rateLimitKey("sign_in:ip", ipSubject(clientIp(req)))
  const [emailFailures, ipTries] = await Promise.all([
    counter.count(emailKey),
    counter.count(ipKey),
  ])
  const hits = Math.min(emailFailures, ipTries)
  await Promise.all([
    counter.clear(emailKey),
    hits > 0 ? counter.unhit(ipKey, RATE_LIMITS["sign_in:ip"].windowMs, hits) : undefined,
  ])
}

/**
 * A middleware that counts one hit on a row for the request's subject, and hands `rate_limited` to
 * the error handler once the subject's limit is spent. A request with no subject (null) is let
 * through uncounted. The counter is the shared Redis client unless a test passes one.
 */
function rateLimitBy<Req extends MedusaRequest>(
  scope: RateLimitScope,
  subjectOf: (req: Req) => string | null,
  counter?: RateLimitCounter
) {
  return async (req: Req, _res: MedusaResponse, next: MedusaNextFunction) => {
    try {
      const subject = subjectOf(req)
      if (subject !== null) {
        await enforceRateLimit(counter ?? redisCounter(redisClient()), scope, subject)
      }
    } catch (error) {
      next(error)
      return
    }
    next()
  }
}

/** A middleware for a row that counts the address. An IPv6 client counts by its /56 network. */
export function rateLimitByIp(scope: IpScope, counter?: RateLimitCounter) {
  return rateLimitBy(scope, (req) => ipSubject(clientIp(req)), counter)
}

/** A middleware for a row that counts the cart, or the payment attempt, in the route's path. */
export function rateLimitByPathId(scope: PathIdScope, counter?: RateLimitCounter) {
  return rateLimitBy(scope, (req) => req.params.id, counter)
}

/**
 * A middleware for a row that counts the signed-in customer, for a route behind Medusa's own
 * authenticate("customer"). A request without one is refused as Medusa refuses it.
 */
export function rateLimitByCustomer(scope: CustomerScope, counter?: RateLimitCounter) {
  return rateLimitBy<MedusaStoreRequest>(
    scope,
    (req) => {
      const customer = req.auth_context?.actor_id
      if (!customer) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Unauthorized")
      return customer
    },
    counter
  )
}

/**
 * A middleware for a row that counts the order an order link's token names, for a route under
 * /store/order-links/:token (ADR 0145). A token that isn't the store's names no order and is let
 * through uncounted: its route answers 404 before it draws anything.
 */
export function rateLimitByLinkedOrder(scope: OrderScope, counter?: RateLimitCounter) {
  return rateLimitBy(
    scope,
    (req) => verifyOrderToken(req.params.token, now())?.order_id ?? null,
    counter
  )
}
