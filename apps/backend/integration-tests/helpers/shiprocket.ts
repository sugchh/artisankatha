import { redisClient } from "../../src/lib/redis"
import { DEFAULT_WEIGHT_SLAB_KG } from "../../src/lib/serviceability"
import {
  SHIPROCKET_CACHE,
  postcodeCacheKey,
  serviceabilityCacheKey,
} from "../../src/modules/shiprocket/client"

// Where the backend's Shiprocket calls go in these tests: the fake Shiprocket that fakes-start.mjs
// starts, or where no fake runs, an address fetch refuses (setup.js).
const API = process.env.SHIPROCKET_API_BASE_URL ?? ""
if (!API) throw new Error("setup.js sets SHIPROCKET_API_BASE_URL before any suite")

/** The PIN code of the warehouse that setup-store makes in the tests, where every parcel starts. */
export const PICKUP_PIN = "723155"

/** The keys of the courier's answers about deliveries to a PIN code, which Redis keeps for hours. */
export const courierCacheKeysOf = (pin: string) => [
  postcodeCacheKey(pin),
  serviceabilityCacheKey({
    pickupPin: PICKUP_PIN,
    deliveryPin: pin,
    weightKg: DEFAULT_WEIGHT_SLAB_KG,
  }),
]

// The answers by delivery PIN code, the browser tests' fake's (tests/fakes/shiprocket) for the
// codes these suites deliver to: the couriers' estimates in days, and whether they collect cash.
// A PIN code no courier serves is answered as the live API answered 999999 on 15 December 2026.
const POSTCODES: Readonly<
  Record<string, { city: string; state: string; etd?: [number, number]; cod?: false }>
> = {
  "700029": { city: "Kolkata", state: "West Bengal", etd: [2, 4] },
  "700030": { city: "Kolkata", state: "West Bengal", etd: [2, 4] },
  "110001": { city: "New Delhi", state: "Delhi", etd: [3, 5] },
  "400001": { city: "Mumbai", state: "Maharashtra", etd: [4, 7] },
  // The fake Shiprocket fails the first AWB request of every shipment to Pune.
  "411001": { city: "Pune", state: "Maharashtra", etd: [3, 5] },
  "781001": { city: "Guwahati", state: "Assam", etd: [6, 9], cod: false },
  // Known to the directory, and no courier serves it.
  "794001": { city: "Tura", state: "Meghalaya" },
}
// Shiprocket down, or throttling, on every call about these.
const OUTAGES: Readonly<Record<string, number>> = { "990503": 503, "990429": 429 }

/** Every delivery PIN code the stand-in answers for. */
const COURIER_PINS = [...Object.keys(POSTCODES), ...Object.keys(OUTAGES)]

/** The delivery check's two calls, which the stand-in answers itself. */
const DELIVERY_CHECK = new Set(["/open/postcode/details", "/courier/serviceability"])

function answer(path: string, params: URLSearchParams): { status: number; body: object } {
  const pin = params.get(path === "/open/postcode/details" ? "postcode" : "delivery_postcode")
  const outage = OUTAGES[pin ?? ""]
  if (outage) return { status: outage, body: { message: "Service Unavailable" } }
  const entry = POSTCODES[pin ?? ""]
  if (path === "/open/postcode/details") {
    if (!entry) {
      return { status: 500, body: { message: `City/State not found for this pincode : ${pin}` } }
    }
    const postcode_details = { postcode: pin, city: entry.city, state: entry.state }
    return { status: 200, body: { success: true, postcode_details } }
  }
  if (!entry?.etd) {
    const message = `No courier service available between ${PICKUP_PIN} and ${pin}`
    return { status: 200, body: { status: 404, message } }
  }
  const cod = entry.cod === false ? 0 : 1
  const couriers = entry.etd.map((days, index) => ({
    courier_company_id: index + 1,
    cod,
    estimated_delivery_days: String(days),
  }))
  return { status: 200, body: { status: 200, data: { available_courier_companies: couriers } } }
}

/**
 * The delivery check's answers for the tests. The stand-in answers its two calls in place of the
 * fake Shiprocket, by the delivery PIN code, so the codes these suites deliver to answer as a suite
 * expects. Every other request goes on to the fetch it found unchanged: the login and a shipment's
 * calls (ADR 0141) to the fake Shiprocket, which keeps the orders it was sent, so a suite can set it
 * up after Razorpay's stand-in. Redis keeps the courier's answers for hours, so before the suite's
 * first case it forgets those of every PIN code it answers for, and the token.
 */
export function standInShiprocket(): void {
  const passOn = globalThis.fetch
  const root = new URL(API).pathname
  globalThis.fetch = async (input, init) => {
    const href = input instanceof Request ? input.url : String(input)
    const url = href.startsWith(API) ? new URL(href) : undefined
    const path = url?.pathname.slice(root.length).replace(/\/$/, "")
    if (!url || !path || !DELIVERY_CHECK.has(path)) return passOn(input, init)
    const { status, body } = answer(path, url.searchParams)
    return Response.json(body, { status })
  }
  beforeAll(async () => {
    await redisClient().del(SHIPROCKET_CACHE.token.key, ...COURIER_PINS.flatMap(courierCacheKeysOf))
  })
  // The runner gives each case the suite's database as it was before the first, so its orders start at
  // the same number again. Shiprocket's account starts anew with it.
  beforeEach(async () => {
    const forgotten = await fetch(`${API}/_fake/forget`, { method: "POST" })
    if (!forgotten.ok) throw new Error(`the fake Shiprocket answered ${forgotten.status}`)
  })
}

/** The adhoc order as the fake Shiprocket was sent it, with the ids and the status the fake gave it. */
export type CourierOrderSent = Readonly<Record<string, unknown>> &
  Readonly<{ shipment_id: string; status: "NEW" | "CANCELED" }>

/** What a shipment sent Shiprocket, read back from the fake, so a suite checks what Shiprocket received. */
export async function readCourierOrder(srOrderId: string): Promise<CourierOrderSent> {
  const response = await fetch(`${API}/_fake/orders/${srOrderId}`)
  if (!response.ok) throw new Error(`the fake Shiprocket answered ${response.status}`)
  return (await response.json()) as CourierOrderSent
}

/** The body of Shiprocket's tracking webhook, as the fake Shiprocket writes it for a scan. */
export type CourierEventSent = Readonly<Record<string, unknown>> &
  Readonly<{ awb: string; current_status: string; current_timestamp: string }>

/**
 * The courier scans the parcel with this AWB (ADR 0143): the fake Shiprocket keeps the status,
 * which its tracking read then answers, and answers the webhook body Shiprocket sends for the scan,
 * which a suite posts to the store.
 */
export async function courierScan(awb: string, status: string): Promise<CourierEventSent> {
  const response = await fetch(`${API}/_fake/shipments/${awb}/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status }),
  })
  if (!response.ok) throw new Error(`the fake Shiprocket answered ${response.status}`)
  return (await response.json()) as CourierEventSent
}

/**
 * Another courier takes the parcel with this AWB, as the operator chooses in Shiprocket's panel (ADR
 * 0207): the AWB that it has from now on. The old one's scans can still come.
 */
export async function givenAnotherAwb(awb: string): Promise<string> {
  const response = await fetch(`${API}/_fake/shipments/${awb}/reassign`, { method: "POST" })
  if (!response.ok) throw new Error(`the fake Shiprocket answered ${response.status}`)
  return ((await response.json()) as { awb: string }).awb
}

/**
 * A parcel that Shiprocket has, with its AWB, and that no shipment of the store has. Its order says who
 * booked it as the store's own do, by a comment, or says nothing, as those of the old store.
 */
export async function bookedElsewhere(reference: string, comment?: string): Promise<string> {
  const asked = async (path: string, body: object) => {
    const response = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { authorization: "Bearer fake-token-1", "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`the fake Shiprocket answered ${response.status}`)
    return (await response.json()) as any
  }
  const { shipment_id } = await asked("/orders/create/adhoc", {
    ...{ order_id: reference, order_date: "2026-10-06 11:30", pickup_location: "Para, Purulia" },
    ...{ billing_customer_name: "Asha", billing_last_name: "Sen", billing_phone: "9876543210" },
    ...{ billing_address: "12 Lake Road", billing_city: "Kolkata", billing_pincode: "700029" },
    ...{ billing_state: "West Bengal", billing_country: "India", billing_email: "a@example.com" },
    ...{ shipping_is_billing: true, order_items: [{ name: "Stole", sku: "S1", units: 1 }] },
    ...{ payment_method: "COD", sub_total: 1499, shipping_charges: 99 },
    ...{ length: 30, breadth: 25, height: 5, weight: 0.5 },
    ...(comment && { comment }),
  })
  return (await asked("/courier/assign/awb", { shipment_id })).response.data.awb_code
}
