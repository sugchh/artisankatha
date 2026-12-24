import type { CourierEstimate } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { Logger } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import type Redis from "ioredis"

import { config } from "../../config/env"
import { assertHeld } from "../../lib/lease"
import { redisClient } from "../../lib/redis"

// Shiprocket's API, as its published API collection shapes it: the login and its token; for the
// delivery check, the postcode directory and the couriers' serviceability, each answer kept in Redis
// for a while; for Create shipment (ADR 0141), the adhoc order, the AWB, the pickup, the label, the
// cancel and the search for an order already booked; for setup-store --check, the account's
// pickup locations; and the tracking read that confirms a courier event (ADR 0143). Each attempt
// has 5 seconds; a 408, 429, 5xx or a failed attempt gets one retry, and a 401 a fresh login and
// one repeat. Calls at the same time share one login, and a refused login isn't repeated for 15
// minutes, since Shiprocket blocks an API user after too many failed ones. A log line carries a
// fixed label alone: never the credentials, a PIN code, an address or Shiprocket's words. A 404, in
// the status or inside a 200's body, or an empty list of couriers, is Shiprocket's no. Any other
// refusal of a lookup, a 2xx with nothing to read, or a cache that fails is no answer, so neither a
// bad day at Shiprocket nor a Redis outage ever says the store doesn't deliver somewhere. A
// shipment call Shiprocket refuses is `refused`, in Shiprocket's own words, for the operator to
// read and fix before they resume.

/** Shiprocket's API. The tests give the client another address. */
export const SHIPROCKET_API = "https://apiv2.shiprocket.in/v1/external"

type ShiprocketErrorKind = "unavailable" | "unauthenticated" | "refused"

/**
 * Shiprocket couldn't be used: it was down after the retry, it refused the credentials, or it
 * refused a shipment call, whose message is then Shiprocket's own words.
 */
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

/** One piece of an adhoc order: per unit, in rupees with GST in them. */
export type CourierOrderItem = Readonly<{
  name: string
  sku: string
  units: number
  selling_price: number
  /** The GST percentage. */
  tax: number
  hsn: string
}>

/**
 * `POST /orders/create/adhoc`, in the field names of Shiprocket's collection: the delivery address
 * as the billing one (`shipping_is_billing`), the parcel in centimetres and kilograms, amounts in
 * rupees.
 */
export type CourierOrder = Readonly<{
  order_id: string
  /** "2026-10-06 11:30", IST. */
  order_date: string
  pickup_location: string
  billing_customer_name: string
  billing_last_name: string
  billing_address: string
  billing_address_2: string
  billing_city: string
  billing_pincode: string
  billing_state: string
  billing_country: string
  billing_email: string
  billing_phone: string
  shipping_is_billing: true
  order_items: readonly CourierOrderItem[]
  payment_method: "COD" | "Prepaid"
  shipping_charges: number
  sub_total: number
  length: number
  breadth: number
  height: number
  weight: number
  invoice_number: string
  ewaybill_no?: string
  /** Kept with the order and listed with it: the store's own id of the order it is for (ADR 0171). */
  comment?: string
}>

/** A pickup location as Shiprocket's panel keeps it, under the nickname every adhoc order names. */
export type PickupLocation = Readonly<{
  name: string
  address: string
  address_2: string
  city: string
  state: string
  pin_code: string
}>

/**
 * A live order Shiprocket keeps under a reference of the store's: what a booking whose answer was lost
 * left there, or an order of somebody else's. Its way to pay, its total in rupees, its PIN code, its
 * buyer's name and phone and the minute it was placed tell which, and each is left out when
 * Shiprocket's answer doesn't say it.
 */
export type FoundOrder = Readonly<{
  orderId: string
  shipmentId: string
  awb: string | null
  pickupBooked: boolean
  paymentMethod?: CourierOrder["payment_method"]
  total?: number
  pincode?: string
  name?: string
  phone?: string
  /** "2026-10-06 11:30", IST, as the store sends it. */
  placedAt?: string
  /** The store's own id of the order it was booked for, which its comment names. */
  madeFor?: string
}>

/** Whatever Shiprocket has under a reference: it can be cancelled, or have no shipment. */
export type OrderUnderReference = Omit<FoundOrder, "shipmentId"> &
  Readonly<{ shipmentId: string | null; cancelled: boolean }>

/** The shipment calls of Create shipment and of the fulfilment provider's cancel. */
export interface ShiprocketShipments {
  /**
   * Makes Shiprocket's order and its shipment from an adhoc order. Under a reference that the account
   * has had, Shiprocket makes none and answers with the order it has, a cancelled one too. `existed`
   * says so where the answer shows it: an order that has an AWB, or that isn't new.
   */
  createOrder(
    order: CourierOrder
  ): Promise<Readonly<{ orderId: string; shipmentId: string; existed?: true }>>
  /** Gives the shipment its AWB, with the courier Shiprocket recommends. */
  assignAwb(shipmentId: string): Promise<Readonly<{ awb: string; courierName: string }>>
  requestPickup(shipmentId: string): Promise<void>
  generateLabel(shipmentId: string): Promise<Readonly<{ labelUrl: string }>>
  /** Cancels Shiprocket's order, and its shipment and AWB with it. */
  cancelOrder(orderId: string): Promise<void>
  /** The live order Shiprocket keeps under the store's reference, or none. */
  findOrder(reference: string): Promise<FoundOrder | null>
}

/** Every call the store makes to Shiprocket. */
export type ShiprocketClient = ShiprocketLookups &
  ShiprocketShipments &
  Readonly<{
    /** Every order that Shiprocket has under a reference of the store's, the cancelled ones too. */
    ordersUnder(reference: string): Promise<OrderUnderReference[]>
    /**
     * Whether Shiprocket lists the order it gave this id, under the store's reference, as cancelled.
     * One that it doesn't list isn't said to be.
     */
    isCancelled(reference: string, orderId: string): Promise<boolean>
    /** The account's pickup locations, which setup-store --check compares with the warehouse. */
    pickupLocations(): Promise<PickupLocation[]>
    /**
     * The AWB's current status as the tracking read words it ("Delivered"), or none while
     * Shiprocket has no scan for it or doesn't know it. A courier event's Delivered is confirmed
     * by it (ADR 0143).
     */
    trackingStatus(awb: string): Promise<string | null>
  }>

/** Shiprocket's public tracking page for an AWB, which the fulfilment's label links to. */
export const trackingPageOf = (awb: string) =>
  `https://shiprocket.co/tracking/${encodeURIComponent(awb)}`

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

// An id or a code that Shiprocket sends as a number or as text, read as text.
const Id = z.union([z.number().transform(String), z.string().trim().min(1)])
// A text that says something.
const Words = z.string().trim().min(1)
// An amount in rupees, which Shiprocket sends as a number or as text ("1598.00").
const RupeesText = z.union([
  z.number(),
  z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .transform(Number),
])

const CreatedOrder = z.object({
  order_id: Id,
  shipment_id: Id,
  status: Words.optional().catch(undefined),
  awb_code: Id.nullish().catch(undefined),
})
const AssignedAwb = z.object({
  awb_assign_status: z.literal(1),
  response: z.object({
    data: z.object({ awb_code: Id, courier_name: z.string().catch("") }),
  }),
})
// Why no AWB came: Shiprocket's words inside a 200.
const AwbRefusal = z.object({ response: z.object({ data: z.object({ awb_assign_error: Words }) }) })
const BookedPickup = z.object({ pickup_status: z.literal(1) })
const PickupRefusal = z.object({ response: z.object({ data: Words }) })
const Label = z.object({ label_created: z.literal(1), label_url: Words })
const LabelRefusal = z.object({ response: Words })
// "Get all Orders": a list, and in it each order with its shipments. A field that won't read
// reads as none.
const Listed = z.object({ data: z.array(z.unknown()) })
const ListedOrder = z.object({
  id: Id.optional().catch(undefined),
  channel_order_id: z.unknown(),
  status: z.unknown(),
  payment_method: Words.optional().catch(undefined),
  total: RupeesText.optional().catch(undefined),
  customer_pincode: Id.optional().catch(undefined),
  customer_name: Words.optional().catch(undefined),
  customer_phone: Id.optional().catch(undefined),
  channel_created_at: Words.optional().catch(undefined),
  comment: Words.optional().catch(undefined),
  shipments: z
    .array(
      z.object({
        id: Id.optional().catch(undefined),
        awb: Id.nullish().catch(undefined),
        pickup_scheduled_date: Words.nullish().catch(undefined),
        pickup_token_number: Words.nullish().catch(undefined),
      })
    )
    .catch([]),
})
/** "CANCELED", and "CANCELLATION REQUESTED" while the courier hasn't said yes to it. */
const isCancelledOrder = (status: unknown) =>
  typeof status === "string" && status.toUpperCase().startsWith("CANCEL")
/** A new order's status, as Create Custom Order answers it. */
const isNewOrder = (status: string | undefined) => status === undefined || /^new$/i.test(status)
/** Medusa's own id of an order, wherever a comment has it. */
const ORDER_ID = /\border_[0-9A-Z]{26}\b/
/** Shiprocket lists an order's way to pay in lower case, and an adhoc order names it as here. */
const WAYS_TO_PAY = new Map([
  ["cod", "COD"],
  ["prepaid", "Prepaid"],
] as const) as ReadonlyMap<string, CourierOrder["payment_method"]>
const PickupLocationList = z.object({ data: z.object({ shipping_address: z.array(z.unknown()) }) })
const ListedPickupLocation = z.object({
  pickup_location: z.string().catch(""),
  address: z.string().catch(""),
  address_2: z.string().nullish().catch(""),
  city: z.string().catch(""),
  state: z.string().catch(""),
  pin_code: Id.catch(""),
})
// "Get Tracking through AWB": the shipments that carry the AWB, or track_status 0 before the first
// scan. Each shipment's AWB and status read as none when they won't read.
const Tracking = z.object({
  tracking_data: z.union([
    z.object({ shipment_track: z.array(z.unknown()) }),
    z.object({ track_status: z.literal(0) }),
  ]),
})
const ShipmentTrack = z.object({
  awb_code: Id.optional().catch(undefined),
  current_status: Words.optional().catch(undefined),
})
// Shiprocket's words for a refusal: its message, and the first field error of a 422.
const NO_REASON = "Shiprocket gave no reason"
const Refusal = z.object({
  message: Words.catch(NO_REASON),
  errors: z.record(z.string(), z.unknown()).catch({}),
})

// A PIN code no courier serves: the live API answers 200, with the 404 in its body.
const NoCourier = z.object({ status: z.literal(404) })
// A PIN code the directory doesn't know: the live API answers 500, and its collection shows a 403.
const UnknownPostcode = z.object({ message: z.string().regex(/not found for/i) })

const DEFAULT_TIMEOUT_MS = 5_000
const RETRY_STATUSES = new Set([408, 429])
const REFUSED_LOGIN_MS = 15 * 60_000

type Call =
  | "login"
  | "postcode"
  | "serviceability"
  | "order"
  | "awb"
  | "pickup"
  | "label"
  | "cancel"
  | "find_order"
  | "pickup_locations"
  | "tracking"
type Reply = Readonly<{ status: number; body: unknown }>

export function createShiprocketClient(deps: ShiprocketClientDeps): ShiprocketClient {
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

  /** A call with the kept token, or a fresh login, and on a 401 a fresh login and one repeat. */
  async function authenticated(call: Call, url: URL, body?: unknown): Promise<Reply> {
    // A run that lost its lock books and cancels nothing any more: another may be at the same.
    if (body !== undefined) assertHeld()
    const request = (token: string) =>
      send(call, url, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bearer ${token}`,
          ...(body !== undefined && { "content-type": "application/json" }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      })

    const token = (await cached(SHIPROCKET_CACHE.token.key)) ?? (await freshToken())
    let reply = await request(token)
    if (reply.status === 401) {
      reply = await request(await freshToken())
      if (reply.status === 401) {
        warn(call, "unauthenticated after refresh")
        throw new ShiprocketError("unauthenticated", "the courier API refused the fresh token")
      }
    }
    return reply
  }

  /**
   * A lookup. A 404, or the directory's words for a PIN code it doesn't know, is an answer the
   * caller reads; any other refusal is `unavailable`.
   */
  async function get(call: Call, path: string, params: Record<string, string> = {}) {
    const url = new URL(`${deps.baseUrl}${path}`)
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
    const reply = await authenticated(call, url)
    if (reply.status < 300 || reply.status === 404 || isUnknownPostcode(call, reply)) return reply
    throw unavailable(call, reply.status)
  }

  /** A shipment call: any refusal is Shiprocket's word on this shipment, which the operator reads. */
  async function post(call: Call, path: string, body: unknown): Promise<Reply> {
    const reply = await authenticated(call, new URL(`${deps.baseUrl}${path}`), body)
    if (reply.status >= 300) throw refused(call, reply.status, refusalOf(reply.body))
    return reply
  }

  /**
   * "Get all Orders", searched by the channel's order id, which is the store's reference: every order
   * under it, the cancelled ones too. The search matches more than the whole reference, so AK-1042
   * finds AK-10420 too, and a page holds 15 unless it is asked for more. Anything but a list is no
   * answer: it never says that a reference is free.
   */
  async function ordersUnder(reference: string): Promise<OrderUnderReference[]> {
    const { status, body } = await get("find_order", "/orders", {
      search: reference,
      per_page: "200",
    })
    const list = Listed.safeParse(body)
    if (!list.success) throw unavailable("find_order", status)
    return rowsOf(list.data.data, ListedOrder)
      .filter((row) => row.channel_order_id === reference && row.id !== undefined)
      .map((order) => {
        const [shipment] = order.shipments
        return {
          orderId: order.id!,
          shipmentId: shipment?.id ?? null,
          awb: shipment?.awb ?? null,
          pickupBooked: Boolean(shipment?.pickup_scheduled_date ?? shipment?.pickup_token_number),
          cancelled: isCancelledOrder(order.status),
          paymentMethod: WAYS_TO_PAY.get(order.payment_method?.toLowerCase() ?? ""),
          total: order.total,
          pincode: order.customer_pincode,
          name: order.customer_name,
          phone: order.customer_phone,
          placedAt: minuteOf(order.channel_created_at),
          madeFor: ORDER_ID.exec(order.comment ?? "")?.[0],
        }
      })
  }

  /** Shiprocket's words in the error, and only the call and the status in the log. */
  const refused = (call: Call, status: number | "answer", words: string): ShiprocketError => {
    warn(call, `refused ${status}`)
    return new ShiprocketError("refused", words)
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

    async createOrder(order) {
      const { body } = await post("order", "/orders/create/adhoc", order)
      const answer = CreatedOrder.safeParse(body)
      if (!answer.success) throw refused("order", "answer", refusalOf(body))
      const { order_id, shipment_id, status, awb_code } = answer.data
      return {
        ...{ orderId: order_id, shipmentId: shipment_id },
        ...((awb_code || !isNewOrder(status)) && { existed: true as const }),
      }
    },

    async assignAwb(shipmentId) {
      const { body } = await post("awb", "/courier/assign/awb", { shipment_id: Number(shipmentId) })
      const answer = AssignedAwb.safeParse(body)
      if (!answer.success) {
        const why = AwbRefusal.safeParse(body)
        throw refused(
          "awb",
          "answer",
          why.success ? why.data.response.data.awb_assign_error : refusalOf(body)
        )
      }
      const { awb_code, courier_name } = answer.data.response.data
      return { awb: awb_code, courierName: courier_name }
    },

    async requestPickup(shipmentId) {
      const { body } = await post("pickup", "/courier/generate/pickup", {
        shipment_id: [Number(shipmentId)],
      })
      if (BookedPickup.safeParse(body).success) return
      const why = PickupRefusal.safeParse(body)
      throw refused("pickup", "answer", why.success ? why.data.response.data : refusalOf(body))
    },

    async generateLabel(shipmentId) {
      const { body } = await post("label", "/courier/generate/label", {
        shipment_id: [Number(shipmentId)],
      })
      const answer = Label.safeParse(body)
      if (answer.success) return { labelUrl: answer.data.label_url }
      const why = LabelRefusal.safeParse(body)
      throw refused("label", "answer", why.success ? why.data.response : refusalOf(body))
    },

    async cancelOrder(orderId) {
      await post("cancel", "/orders/cancel", { ids: [Number(orderId)] })
    },

    ordersUnder,

    // The one order under the reference that isn't cancelled, with its first shipment.
    async findOrder(reference) {
      const order = (await ordersUnder(reference)).find(({ cancelled }) => !cancelled)
      if (!order?.shipmentId) return null
      const { cancelled: _, shipmentId, ...found } = order
      return { ...found, shipmentId }
    },

    async isCancelled(reference, orderId) {
      return (await ordersUnder(reference)).some((one) => one.orderId === orderId && one.cancelled)
    },

    async pickupLocations() {
      const { status, body } = await get("pickup_locations", "/settings/company/pickup")
      const list = status < 300 ? PickupLocationList.safeParse(body) : undefined
      if (!list?.success) throw unavailable("pickup_locations", status)
      return rowsOf(list.data.data.shipping_address, ListedPickupLocation).map((row) => ({
        name: row.pickup_location,
        address: row.address,
        address_2: row.address_2 ?? "",
        city: row.city,
        state: row.state,
        pin_code: row.pin_code,
      }))
    },

    // A 2xx with nothing to read is no answer, as for the delivery check, so a page served with a
    // 200 never reads as "not delivered".
    async trackingStatus(awb) {
      const { status, body } = await get(
        "tracking",
        `/courier/track/awb/${encodeURIComponent(awb)}`
      )
      if (status === 404) return null
      const answer = Tracking.safeParse(body)
      if (!answer.success) throw unavailable("tracking", status)
      const data = answer.data.tracking_data
      if (!("shipment_track" in data)) return null
      const track = rowsOf(data.shipment_track, ShipmentTrack).find((row) => row.awb_code === awb)
      return track?.current_status ?? null
    },
  }
}

/** Shiprocket's words for a refusal: its message, then the first field error, as its panel shows them. */
function refusalOf(body: unknown): string {
  const refusal = Refusal.safeParse(body)
  if (!refusal.success) return NO_REASON
  const { message, errors } = refusal.data
  const [first] = Object.values(errors).flatMap((value) => (Array.isArray(value) ? value : [value]))
  return typeof first === "string" ? `${message} ${first}` : message
}

const MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec"

/**
 * The minute a listed order was placed, as the store sent it: Shiprocket writes a time with the year
 * first, or as "24 Jul 2026, 11:11 AM". None when it writes it in another way.
 */
function minuteOf(text: string | undefined): string | undefined {
  const yearFirst = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})(:\d{2})?$/.exec(text ?? "")
  if (yearFirst) return `${yearFirst[1]} ${yearFirst[2]}`
  const words = /^(\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4}),? (\d{1,2}):(\d{2}) ([AP])M$/i.exec(
    text ?? ""
  )
  if (!words) return undefined
  const [, day, month, year, hour, minute, half] = words
  const at = MONTHS.toLowerCase().indexOf(month!.toLowerCase())
  if (at < 0) return undefined
  const two = (value: number) => String(value).padStart(2, "0")
  const hours = (Number(hour) % 12) + (half!.toUpperCase() === "P" ? 12 : 0)
  return `${year}-${two(at / 3 + 1)}-${two(Number(day))} ${two(hours)}:${minute}`
}

/** The rows of a list that read, leaving out any that don't. */
function rowsOf<T>(rows: readonly unknown[] | undefined, schema: z.ZodType<T>): T[] {
  return (rows ?? []).flatMap((row) => {
    const parsed = schema.safeParse(row)
    return parsed.success ? [parsed.data] : []
  })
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

  const rows = rowsOf(couriers, Courier)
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
// on first use as the Redis client is. A backend without the API user can't check a PIN code or
// book a parcel: an error to fix in .env, not a courier outage.
let instance: ShiprocketClient | undefined

export function shiprocketClient(): ShiprocketClient {
  if (!instance) {
    if (config.phase !== "run" || !config.shiprocket) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "Shiprocket isn't set up: set SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD and SHIPROCKET_WEBHOOK_TOKEN"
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
