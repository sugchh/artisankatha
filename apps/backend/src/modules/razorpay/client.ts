import type { Logger } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"

import { assertHeld } from "../../lib/lease"

/** Razorpay's API. The tests give the client another address. */
export const RAZORPAY_API = "https://api.razorpay.com/v1"
const TIMEOUT_MS = 10_000
/** How long to wait after too many requests, when Razorpay doesn't say, and the most it can ask for. */
const BUSY_WAIT_S = 2
const MOST_WAIT_S = 5
/** How many refunds Razorpay's documents say that one read of a payment's answers, and at most. */
const REFUNDS_PAGE = 10
const MOST_REFUNDS = 100

type RazorpayErrorKind = "unavailable" | "refused"

/** Razorpay couldn't be used: it was down, slow or busy (`unavailable`), or it said no (`refused`). */
export class RazorpayError extends Error {
  /** Whether it was busy and turned the call away unread, so that it did nothing. */
  readonly turnedAway: boolean

  constructor(
    readonly kind: RazorpayErrorKind,
    message: string,
    { turnedAway = false }: Readonly<{ turnedAway?: boolean }> = {}
  ) {
    super(message)
    this.name = "RazorpayError"
    this.turnedAway = turnedAway
  }
}

// What the store reads of Razorpay's answers. Everything else is dropped here, so the payer's
// email, phone and UPI id reach neither Medusa's database nor a log. Amounts are in paise.
const Paise = z.number().int().nonnegative()
// Razorpay sends notes as an object, or as an empty list when there are none.
const Notes = z
  .unknown()
  .transform((notes): Record<string, string> =>
    typeof notes === "object" && notes !== null && !Array.isArray(notes)
      ? Object.fromEntries(Object.entries(notes).filter(([, note]) => typeof note === "string"))
      : {}
  )
const Order = z.object({
  id: z.string(),
  amount: Paise,
  currency: z.string(),
  receipt: z.string().nullable(),
  status: z.string(),
  notes: Notes,
})
const Payment = z.object({
  id: z.string(),
  order_id: z.string().nullable(),
  amount: Paise,
  currency: z.string(),
  status: z.enum(["created", "authorized", "captured", "refunded", "failed"]),
  method: z.string().nullable(),
  created_at: z.number(),
  /** What went back of it, in every refund that Razorpay didn't fail. */
  amount_refunded: Paise.optional(),
  notes: Notes,
})
const Refund = z
  .object({
    id: z.string(),
    payment_id: z.string(),
    amount: Paise,
    receipt: z.string().nullable(),
    status: z.enum(["pending", "processed", "failed"]),
    // Only the operator's words need its time, so a refund without one is read all the same.
    created_at: z.number().optional(),
    acquirer_data: z.record(z.string(), z.unknown()).nullish(),
  })
  .transform(({ acquirer_data, ...refund }) => {
    // The bank's reference for the refund, once it has one: what a shopper quotes to their bank.
    const { utr, arn, rrn } = acquirer_data ?? {}
    const reference = [utr, arn, rrn].find((one) => typeof one === "string" && one !== "")
    return { ...refund, utr_or_arn: typeof reference === "string" ? reference : null }
  })
// A refund as the account's own list has it, whichever payment it is of.
const RefundMade = z.object({
  id: z.string(),
  payment_id: z.string(),
  amount: Paise,
  status: z.enum(["pending", "processed", "failed"]),
  created_at: z.number(),
})
const listOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) })
// Razorpay's refusal: a code and a description, when it sends them.
const Refusal = z
  .object({ error: z.object({ code: z.string(), description: z.string() }).partial() })
  .partial()
  .catch({})

/**
 * What the store reads of a webhook delivery: its event, and the order or the payment it is about,
 * each with its notes. `order.paid` carries both, and a payment's own events carry the payment.
 */
export const WebhookDelivery = z.object({
  event: z.string(),
  payload: z.object({
    order: z
      .object({ entity: z.object({ id: z.string(), amount_paid: Paise, notes: Notes }) })
      .optional(),
    payment: z
      .object({
        entity: z.object({ order_id: z.string().nullable(), amount: Paise, notes: Notes }),
      })
      .optional(),
  }),
})

export type RazorpayOrder = z.infer<typeof Order>
export type RazorpayPayment = z.infer<typeof Payment>
export type RazorpayRefund = z.infer<typeof Refund>

/** A page of what the account did in a span of time: its two ends in seconds, and what to pass by. */
type Page = Readonly<{ from: number; to: number; skip: number }>
/** How many Razorpay gives in one page at most: it refuses to be asked for 101 (seen, 23 December 2026). */
export const PAGE_SIZE = 100

type Notes = Readonly<Record<string, string>>
type NewOrder = Readonly<{ amount: number; currency: "INR"; receipt: string; notes: Notes }>
/**
 * How fast a refund is asked for (ADR 0199): `normal` takes the banks' 5 to 7 working days, and `optimum`
 * is there at once where the shopper's bank can, for a fee of Razorpay's.
 */
export type RefundSpeed = "normal" | "optimum"
type NewRefund = Readonly<{ amount: number; receipt: string; speed: RefundSpeed; notes: Notes }>

/** The calls that the store makes to Razorpay. */
export type RazorpayApi = ReturnType<typeof createRazorpayClient>

type ClientDeps = Readonly<{
  baseUrl: string
  keyId: string
  keySecret: string
  logger: Pick<Logger, "warn">
  fetch?: typeof fetch
  /** Waits before a call is made again. A test gives one that only counts. */
  wait?: (ms: number) => Promise<void>
}>

type Call = Readonly<{ name: string; path: string; body?: object }>

/** Razorpay's API on the store's key. The key's id is public, and its secret never leaves here. */
export function createRazorpayClient({
  baseUrl,
  keyId,
  keySecret,
  logger,
  fetch = globalThis.fetch,
  wait = (ms) => new Promise((done) => setTimeout(done, ms)),
}: ClientDeps) {
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`
  // A log line names the call and the status, never the key, the address or an id.
  const warn = (call: Call, what: string) => logger.warn(`razorpay ${call.name} ${what}`)

  /** One request. Nothing comes back when the network fails or Razorpay takes too long. */
  async function once(call: Call): Promise<Response | null> {
    const headers = { authorization, ...(call.body && { "content-type": "application/json" }) }
    return fetch(`${baseUrl}${call.path}`, {
      method: call.body ? "POST" : "GET",
      headers,
      body: call.body && JSON.stringify(call.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => {
      warn(call, "network failure")
      return null
    })
  }

  /** How long Razorpay asks a caller to wait after too many requests: 2 or 3 seconds, as seen. */
  function waitAfter({ headers }: Response): number {
    const said = Number(headers.get("retry-after"))
    return Math.min(said > 0 ? said : BUSY_WAIT_S, MOST_WAIT_S) * 1000
  }

  const busy = (response: Response | null) =>
    !response || response.status === 429 || response.status >= 500
  const statusOf = (response: Response | null) => response?.status ?? "failure"

  /** Asks Razorpay, and reads its answer in the shape the store expects, or throws. */
  async function ask<T extends z.ZodType>(call: Call, answer: T): Promise<z.output<T>> {
    // A run that lost its lock moves no money any more: another may be at the same.
    if (call.body) assertHeld()
    let response = await once(call)
    // A read can be asked again. A write can't: a second order, capture or refund isn't the same
    // request. After too many requests either can, once Razorpay's wait is over: it did nothing.
    const refusedUnread = response?.status === 429
    if (busy(response) && (!call.body || refusedUnread)) {
      warn(call, `retry after ${statusOf(response)}`)
      if (response && refusedUnread) await wait(waitAfter(response))
      if (call.body) assertHeld()
      response = await once(call)
    }
    if (!response || busy(response)) {
      warn(call, `unavailable ${statusOf(response)}`)
      const turnedAway = response?.status === 429
      throw new RazorpayError("unavailable", `Razorpay is unavailable (${call.name})`, {
        turnedAway,
      })
    }
    const json: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const { code, description } = Refusal.parse(json).error ?? {}
      warn(call, `refused ${response.status}${code ? ` ${code}` : ""}`)
      const why = description ?? response.status
      throw new RazorpayError("refused", `Razorpay refused the request (${call.name}): ${why}`)
    }
    const read = answer.safeParse(json)
    if (!read.success) {
      warn(call, "unreadable answer")
      throw new RazorpayError("unavailable", `Razorpay answered ${call.name} in an unknown shape`)
    }
    return read.data
  }

  const at = (id: string) => encodeURIComponent(id)
  const pageOf = ({ from, to, skip }: Page) =>
    `?from=${from}&to=${to}&count=${PAGE_SIZE}&skip=${skip}`

  return {
    createOrder: (order: NewOrder) =>
      ask({ name: "createOrder", path: "/orders", body: order }, Order),

    order: (orderId: string) => ask({ name: "order", path: `/orders/${at(orderId)}` }, Order),

    /** Every payment tried on the order, the failed ones too, in the order they were made. */
    async orderPayments(orderId: string): Promise<RazorpayPayment[]> {
      const call = { name: "orderPayments", path: `/orders/${at(orderId)}/payments` }
      const { items } = await ask(call, listOf(Payment))
      return items.sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id))
    },

    /** A page of every payment tried in a span of time, whoever's order it was for. */
    async paymentsMade(page: Page): Promise<RazorpayPayment[]> {
      const call = { name: "paymentsMade", path: `/payments${pageOf(page)}` }
      return (await ask(call, listOf(Payment))).items
    },

    /** A page of every refund asked for in a span of time. */
    async refundsMade(page: Page): Promise<z.infer<typeof RefundMade>[]> {
      const call = { name: "refundsMade", path: `/refunds${pageOf(page)}` }
      return (await ask(call, listOf(RefundMade))).items
    },

    payment: (paymentId: string) =>
      ask({ name: "payment", path: `/payments/${at(paymentId)}` }, Payment),

    capture(paymentId: string, amount: number, currency: string) {
      const call = { name: "capture", path: `/payments/${at(paymentId)}/capture` }
      return ask({ ...call, body: { amount, currency } }, Payment)
    },

    refund(paymentId: string, refund: NewRefund) {
      return ask(
        { name: "refund", path: `/payments/${at(paymentId)}/refund`, body: refund },
        Refund
      )
    },

    /** The payment's refunds, the newest first: the newest 100 of them, if it ever has more. */
    async paymentRefunds(paymentId: string): Promise<RazorpayRefund[]> {
      const call = { name: "paymentRefunds", path: `/payments/${at(paymentId)}/refunds` }
      const { items } = await ask(call, listOf(Refund))
      if (items.length < REFUNDS_PAGE) return items
      const all = { ...call, path: `${call.path}?count=${MOST_REFUNDS}` }
      return (await ask(all, listOf(Refund))).items
    },
  }
}
