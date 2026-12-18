import { redisClient } from "../../src/lib/redis"
import { DEFAULT_WEIGHT_SLAB_KG } from "../../src/lib/serviceability"
import {
  SHIPROCKET_CACHE,
  postcodeCacheKey,
  serviceabilityCacheKey,
} from "../../src/modules/shiprocket/client"

// Where setup.js sends the backend's Shiprocket calls in these tests: an address fetch refuses.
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
  "781001": { city: "Guwahati", state: "Assam", etd: [6, 9], cod: false },
  // Known to the directory, and no courier serves it.
  "794001": { city: "Tura", state: "Meghalaya" },
}
// Shiprocket down, or throttling, on every call about these.
const OUTAGES: Readonly<Record<string, number>> = { "990503": 503, "990429": 429 }

/** Every delivery PIN code the stand-in answers for. */
const COURIER_PINS = [...Object.keys(POSTCODES), ...Object.keys(OUTAGES)]

function answer(path: string, params: URLSearchParams): { status: number; body: object } {
  if (path === "/auth/login") return { status: 200, body: { token: "stand-in-token" } }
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
 * A Shiprocket for the tests. It answers the store's calls to Shiprocket in place of the network,
 * by the delivery PIN code, and passes any other request on to the fetch it found, so a suite can
 * set it up after Razorpay's stand-in. Redis keeps the courier's answers for hours, so before the
 * suite's first case it forgets those of every PIN code it answers for, and the token.
 */
export function standInShiprocket(): void {
  const passOn = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const href = input instanceof Request ? input.url : String(input)
    if (!href.startsWith(API)) return passOn(input, init)
    const url = new URL(href)
    const path = url.pathname.slice(new URL(API).pathname.length).replace(/\/$/, "")
    const { status, body } = answer(path, url.searchParams)
    return Response.json(body, { status })
  }
  beforeAll(async () => {
    await redisClient().del(SHIPROCKET_CACHE.token.key, ...COURIER_PINS.flatMap(courierCacheKeysOf))
  })
}
