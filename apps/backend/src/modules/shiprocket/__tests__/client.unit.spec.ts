import {
  SHIPROCKET_CACHE,
  ShiprocketError,
  createShiprocketClient,
  postcodeCacheKey,
  serviceabilityCacheKey,
  trackingPageOf,
  type ShiprocketClientDeps,
  type TtlCache,
} from "../client"
import { lookupPincode } from "../../../lib/serviceability"

// The old store's client.unit.spec.ts whole. The seams are the network and the cache: `fetch` is a
// scripted stand-in that records every request, the cache an in-memory map that can be told to
// fail. Nothing here reaches Redis or Shiprocket; integration-tests/http/pincodes.spec.ts proves
// the HTTP path. The case on redirects, the cases under "signing in" and the tracking read's case of
// a 2xx with nothing to read are the store's own, and an unknown PIN code is kept for a day, where
// the old store asked Shiprocket again each time.

const EMAIL = "api-user@example.com"
const PASSWORD = "s3cret-shiprocket-password"
const BASE_URL = "http://fakes.test/shiprocket"

// `text` is a body that is not JSON; `stall` sends the headers and then part
// of a body that never ends, until the request's signal aborts the read, as
// fetch does when the timeout fires.
type Scripted = { status: number; body?: unknown; text?: string; stall?: boolean; fail?: boolean }

class MemoryCache implements TtlCache {
  readonly entries = new Map<string, { value: string; ttlSeconds: number }>()
  failing = false

  async get(key: string) {
    if (this.failing) throw new Error("ECONNREFUSED redis")
    return this.entries.get(key)?.value ?? null
  }

  async set(key: string, value: string, ttlSeconds: number) {
    if (this.failing) throw new Error("ECONNREFUSED redis")
    this.entries.set(key, { value, ttlSeconds })
  }
}

function scriptedFetch(script: Scripted[]) {
  const requests: { url: URL; init: RequestInit }[] = []
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: new URL(String(input)), init: init ?? {} })
    const next = script.shift()
    if (!next) throw new Error(`unscripted request ${String(input)}`)
    if (next.fail) throw new TypeError(`fetch failed ${String(input)} ${PASSWORD}`)
    if (next.stall) {
      const signal = init?.signal
      const stalled = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"data":{"available_courier_companies":['))
          signal?.addEventListener("abort", () => controller.error(signal.reason))
        },
      })
      return new Response(stalled, {
        status: next.status,
        headers: { "content-type": "application/json" },
      })
    }
    if (next.text !== undefined) {
      return new Response(next.text, {
        status: next.status,
        headers: { "content-type": "text/html" },
      })
    }
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status,
      headers: { "content-type": "application/json" },
    })
  }
  return { fetch: fetch as unknown as typeof globalThis.fetch, requests }
}

const login = (token = "tok-1"): Scripted => ({ status: 200, body: { token } })
const postcode = (state: string, city: string): Scripted => ({
  status: 200,
  body: { success: true, postcode_details: { postcode: "700029", city, state, country: "India" } },
})
const couriers = (list: { cod: number; days: string }[]): Scripted => ({
  status: 200,
  body: {
    status: 200,
    data: {
      available_courier_companies: list.map((courier, index) => ({
        courier_company_id: index + 1,
        courier_name: `Fake ${index + 1}`,
        cod: courier.cod,
        estimated_delivery_days: courier.days,
        rate: 60,
      })),
    },
  },
})

function client(script: Scripted[], overrides: Partial<ShiprocketClientDeps> = {}) {
  const { fetch, requests } = scriptedFetch(script)
  const cache = new MemoryCache()
  const warnings: string[] = []
  const deps: ShiprocketClientDeps = {
    baseUrl: BASE_URL,
    email: EMAIL,
    password: PASSWORD,
    cache,
    logger: { warn: (message: string) => warnings.push(message) },
    fetch,
    ...overrides,
  }
  return { client: createShiprocketClient(deps), requests, cache, warnings }
}

const query = { pickupPin: "723155", deliveryPin: "700029", weightKg: 0.5 }

describe("cache keys", () => {
  it("name the endpoint and the parameters that change the answer", () => {
    expect(SHIPROCKET_CACHE.token.key).toBe("shiprocket:token")
    expect(SHIPROCKET_CACHE.token.ttlSeconds).toBe(9 * 24 * 3600)
    expect(SHIPROCKET_CACHE.postcodeTtlSeconds).toBe(30 * 24 * 3600)
    expect(SHIPROCKET_CACHE.serviceabilityTtlSeconds).toBe(6 * 3600)
    expect(postcodeCacheKey("700029")).toBe("shiprocket:postcode:700029")
    expect(serviceabilityCacheKey(query)).toBe("shiprocket:serviceability:723155:700029:0.5")
    expect(serviceabilityCacheKey({ ...query, weightKg: 1 })).toBe(
      "shiprocket:serviceability:723155:700029:1"
    )
  })
})

describe("auth", () => {
  it("logs in once, sends the token as a bearer and keeps it for nine days", async () => {
    const {
      client: c,
      requests,
      cache,
    } = client([login(), postcode("West Bengal", "Kolkata"), couriers([{ cod: 1, days: "3" }])])

    await c.postcode("700029")
    await c.serviceability(query)

    expect(requests.map((r) => `${r.init.method ?? "GET"} ${r.url.pathname}`)).toEqual([
      "POST /shiprocket/auth/login",
      "GET /shiprocket/open/postcode/details",
      "GET /shiprocket/courier/serviceability/",
    ])
    expect(JSON.parse(String(requests[0].init.body))).toEqual({ email: EMAIL, password: PASSWORD })
    expect(new Headers(requests[1].init.headers).get("authorization")).toBe("Bearer tok-1")
    expect(cache.entries.get(SHIPROCKET_CACHE.token.key)).toEqual({
      value: "tok-1",
      ttlSeconds: SHIPROCKET_CACHE.token.ttlSeconds,
    })
  })

  it("uses the cached token without logging in", async () => {
    const { client: c, requests, cache } = client([postcode("West Bengal", "Kolkata")])
    await cache.set(SHIPROCKET_CACHE.token.key, "tok-cached", 100)

    await c.postcode("700029")

    expect(requests).toHaveLength(1)
    expect(new Headers(requests[0].init.headers).get("authorization")).toBe("Bearer tok-cached")
  })

  it("refreshes the token on a 401 and repeats the call once", async () => {
    const {
      client: c,
      requests,
      cache,
    } = client([
      { status: 401, body: { message: "Unauthenticated." } },
      login("tok-2"),
      postcode("West Bengal", "Kolkata"),
    ])
    await cache.set(SHIPROCKET_CACHE.token.key, "tok-stale", 100)

    expect(await c.postcode("700029")).toEqual({ state: "West Bengal", district: "Kolkata" })
    expect(requests.map((r) => r.url.pathname)).toEqual([
      "/shiprocket/open/postcode/details",
      "/shiprocket/auth/login",
      "/shiprocket/open/postcode/details",
    ])
    expect(new Headers(requests[2].init.headers).get("authorization")).toBe("Bearer tok-2")
    expect(cache.entries.get(SHIPROCKET_CACHE.token.key)?.value).toBe("tok-2")
  })

  it("gives up after a second 401 as unauthenticated", async () => {
    const {
      client: c,
      requests,
      cache,
    } = client([{ status: 401, body: {} }, login("tok-2"), { status: 401, body: {} }])
    await cache.set(SHIPROCKET_CACHE.token.key, "tok-stale", 100)

    await expect(c.postcode("700029")).rejects.toMatchObject({ kind: "unauthenticated" })
    expect(requests).toHaveLength(3)
  })

  it("reports refused credentials as unauthenticated", async () => {
    const { client: c } = client([{ status: 403, body: { message: "Wrong Password" } }])
    const error = await c.postcode("700029").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ShiprocketError)
    expect(error).toMatchObject({ kind: "unauthenticated" })
  })
})

describe("transport", () => {
  it("retries once on 408, 429 and 5xx and on a network failure, then answers", async () => {
    const { client: c, requests } = client([
      { status: 503, body: {} }, // login
      login(),
      { status: 429, body: {} }, // postcode
      postcode("West Bengal", "Kolkata"),
      { status: 408 }, // serviceability
      couriers([{ cod: 1, days: "3" }]),
    ])

    expect(await c.postcode("700029")).toEqual({ state: "West Bengal", district: "Kolkata" })
    expect(await c.serviceability(query)).toMatchObject({ serviceable: true })
    expect(requests).toHaveLength(6)
  })

  it("fails as unavailable after the one retry, and logs a fixed label without the credentials, the PIN or the URL", async () => {
    const { client: c, warnings } = client([
      login(),
      { fail: true, status: 0 },
      { status: 502, body: {} },
    ])

    const error = await c.postcode("700029").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ShiprocketError)
    expect(error).toMatchObject({ kind: "unavailable" })
    expect((error as Error).message).not.toContain(PASSWORD)
    expect(warnings.length).toBeGreaterThan(0)
    for (const line of warnings) {
      expect(line).not.toContain(PASSWORD)
      expect(line).not.toContain(EMAIL)
      expect(line).not.toContain("700029")
      expect(line).not.toContain(BASE_URL)
    }
  })

  it("treats any refusal other than a 404 as an outage, never as a denial, and caches nothing", async () => {
    const { client: c, cache } = client([
      login(),
      { status: 422, body: { message: "Unprocessable" } },
      { status: 400, body: { message: "Bad request" } },
    ])

    await expect(c.postcode("700029")).rejects.toMatchObject({ kind: "unavailable" })
    await expect(c.serviceability(query)).rejects.toMatchObject({ kind: "unavailable" })
    expect(cache.entries.has(postcodeCacheKey("700029"))).toBe(false)
    expect(cache.entries.has(serviceabilityCacheKey(query))).toBe(false)
  })

  it("sends every request with a 5 s timeout signal", async () => {
    const { client: c, requests } = client([login(), postcode("West Bengal", "Kolkata")])
    await c.postcode("700029")
    for (const request of requests) {
      expect(request.init.signal).toBeInstanceOf(AbortSignal)
    }
  })

  it("refuses every redirect, so the login's body never goes on to another address", async () => {
    const { client: c, requests } = client([login(), postcode("West Bengal", "Kolkata")])
    await c.postcode("700029")
    expect(requests.map((request) => request.init.redirect)).toEqual(["error", "error"])
  })
})

// The store's own cases. Shiprocket blocks an API user after too many failed sign-ins, and one PIN
// code asks for its place and its couriers at the same time, so the client signs in once for both
// and leaves a refused sign-in alone for a while.
describe("signing in", () => {
  const SIGN_IN = "/shiprocket/auth/login"
  const POSTCODE = "/shiprocket/open/postcode/details"
  const COURIERS = "/shiprocket/courier/serviceability/"
  const paths = (requests: readonly { url: URL }[]) => requests.map((r) => r.url.pathname)
  const kolkata = { state: "West Bengal", district: "Kolkata" }

  afterEach(() => {
    jest.useRealTimers()
  })

  it("signs in once for two lookups at the same time", async () => {
    const { client: c, requests } = client([
      login(),
      postcode("West Bengal", "Kolkata"),
      couriers([{ cod: 1, days: "3" }]),
    ])

    const answers = await Promise.allSettled([c.postcode("700029"), c.serviceability(query)])

    expect(paths(requests)).toEqual([SIGN_IN, POSTCODE, COURIERS])
    expect(answers).toMatchObject([{ value: kolkata }, { value: { serviceable: true } }])
  })

  it("signs in once for two lookups at the same time whose kept token gets a 401", async () => {
    const {
      client: c,
      requests,
      cache,
    } = client([
      { status: 401, body: {} },
      { status: 401, body: {} },
      login("tok-2"),
      postcode("West Bengal", "Kolkata"),
      couriers([{ cod: 1, days: "3" }]),
    ])
    await cache.set(SHIPROCKET_CACHE.token.key, "tok-stale", 100)

    const answers = await Promise.allSettled([c.postcode("700029"), c.serviceability(query)])

    expect(paths(requests)).toEqual([POSTCODE, COURIERS, SIGN_IN, POSTCODE, COURIERS])
    expect(answers).toMatchObject([{ value: kolkata }, { value: { serviceable: true } }])
    expect(
      requests.slice(3).map((request) => new Headers(request.init.headers).get("authorization"))
    ).toEqual(["Bearer tok-2", "Bearer tok-2"])
  })

  it.each<[string, Scripted]>([
    ["a 403", { status: 403, body: { message: "Wrong Password" } }],
    ["a 200 without a token", { status: 200, body: { message: "Blocked" } }],
  ])("leaves a sign-in refused with %s alone for 15 minutes, then tries again", async (_, no) => {
    jest.useFakeTimers()
    const {
      client: c,
      requests,
      warnings,
    } = client([no, login(), postcode("West Bengal", "Kolkata")])

    await expect(c.postcode("700029")).rejects.toMatchObject({ kind: "unauthenticated" })
    jest.advanceTimersByTime(15 * 60_000 - 1)
    await expect(c.postcode("700029")).rejects.toMatchObject({ kind: "unauthenticated" })
    await expect(c.serviceability(query)).rejects.toMatchObject({ kind: "unauthenticated" })
    expect(paths(requests)).toEqual([SIGN_IN])
    expect(warnings).toEqual([`shiprocket login refused ${no.status}`])

    jest.advanceTimersByTime(1)
    expect(await c.postcode("700029")).toEqual(kolkata)
    expect(paths(requests)).toEqual([SIGN_IN, SIGN_IN, POSTCODE])
  })

  it.each<[string, Scripted]>([
    ["a failed network", { status: 0, fail: true }],
    ["a 408", { status: 408 }],
    ["a 429", { status: 429 }],
    ["a 503", { status: 503 }],
  ])("tries again at once after %s at sign-in, an outage", async (_, outage) => {
    const { client: c } = client([outage, outage, login(), postcode("West Bengal", "Kolkata")])

    await expect(c.postcode("700029")).rejects.toMatchObject({ kind: "unavailable" })
    expect(await c.postcode("700029")).toEqual(kolkata)
  })
})

// The store's own cases: what the live API answered for 999999, a PIN code nobody has, on 15
// December 2026. Its published collection shows the directory's no as a 403, so both are read.
describe("a PIN code Shiprocket doesn't know or serve, in the live API's words", () => {
  const NO_COURIER = {
    status: 200,
    body: { status: 404, message: "No courier service available between 723155 and 999999" },
  }

  it("reads the 404 in a 200's body as no courier, and keeps that for six hours", async () => {
    const { client: c, cache, warnings } = client([login(), NO_COURIER])
    const nowhere = { ...query, deliveryPin: "999999" }

    expect(await c.serviceability(nowhere)).toEqual({ serviceable: false })
    expect(cache.entries.get(serviceabilityCacheKey(nowhere))?.ttlSeconds).toBe(
      SHIPROCKET_CACHE.serviceabilityTtlSeconds
    )
    expect(warnings).toEqual([])
  })

  it.each<[string, Scripted]>([
    [
      "the live API's 500",
      { status: 500, body: { message: "City/State not found for this pincode : 999999" } },
    ],
    [
      "the collection's 403",
      { status: 403, body: { message: "Mapped City-State details not found for 999999" } },
    ],
  ])(
    "reads %s as a PIN code the directory doesn't know, asked once and kept a day",
    async (_, no) => {
      const { client: c, cache, requests, warnings } = client([login(), no])

      expect(await c.postcode("999999")).toBeNull()
      expect(requests).toHaveLength(2)
      expect(cache.entries.get(postcodeCacheKey("999999"))).toEqual({
        value: "null",
        ttlSeconds: SHIPROCKET_CACHE.unknownPostcodeTtlSeconds,
      })
      expect(warnings).toEqual([])
    }
  )

  it("keeps any other 500 from the directory an outage, tried once more and not kept", async () => {
    const down = { status: 500, body: { message: "Server Error" } }
    const { client: c, cache } = client([login(), down, down])

    await expect(c.postcode("999999")).rejects.toMatchObject({ kind: "unavailable" })
    expect(cache.entries.has(postcodeCacheKey("999999"))).toBe(false)
  })
})

describe("postcode", () => {
  it("answers the state and district, caching them for 30 days", async () => {
    const { client: c, requests, cache } = client([login(), postcode("West Bengal", "Kolkata")])

    expect(await c.postcode("700029")).toEqual({ state: "West Bengal", district: "Kolkata" })
    expect(requests[1].url.searchParams.get("postcode")).toBe("700029")
    expect(cache.entries.get(postcodeCacheKey("700029"))).toEqual({
      value: JSON.stringify({ state: "West Bengal", district: "Kolkata" }),
      ttlSeconds: SHIPROCKET_CACHE.postcodeTtlSeconds,
    })

    expect(await c.postcode("700029")).toEqual({ state: "West Bengal", district: "Kolkata" })
    expect(requests).toHaveLength(2)
  })

  it("answers null for a PIN the directory does not know, and keeps that for a day", async () => {
    const {
      client: c,
      cache,
      requests,
    } = client([login(), { status: 404, body: { success: false, message: "Invalid postcode" } }])
    expect(await c.postcode("999999")).toBeNull()
    expect(SHIPROCKET_CACHE.unknownPostcodeTtlSeconds).toBe(24 * 3600)
    expect(cache.entries.get(postcodeCacheKey("999999"))).toEqual({
      value: "null",
      ttlSeconds: SHIPROCKET_CACHE.unknownPostcodeTtlSeconds,
    })

    expect(await c.postcode("999999")).toBeNull()
    expect(requests).toHaveLength(2)
  })

  it("treats a 200 without success or details as unknown too", async () => {
    const { client: c } = client([login(), { status: 200, body: { success: false } }])
    expect(await c.postcode("999999")).toBeNull()
  })
})

describe("serviceability", () => {
  it("asks for every courier with the pickup PIN, delivery PIN and weight, and reads service, COD and the estimate off them", async () => {
    const {
      client: c,
      requests,
      cache,
    } = client([
      login(),
      couriers([
        { cod: 1, days: "3" },
        { cod: 0, days: "5" },
      ]),
    ])

    const answer = await c.serviceability(query)
    expect(answer).toEqual({
      serviceable: true,
      codAvailable: true,
      etd: { minDays: 3, maxDays: 5 },
    })
    const params = requests[1].url.searchParams
    expect(params.get("pickup_postcode")).toBe("723155")
    expect(params.get("delivery_postcode")).toBe("700029")
    expect(params.get("cod")).toBe("0")
    expect(params.get("weight")).toBe("0.5")
    expect(cache.entries.get(serviceabilityCacheKey(query))).toEqual({
      value: JSON.stringify(answer),
      ttlSeconds: SHIPROCKET_CACHE.serviceabilityTtlSeconds,
    })
  })

  it("says COD is unavailable when no courier carries it", async () => {
    const { client: c } = client([login(), couriers([{ cod: 0, days: "4" }])])
    expect(await c.serviceability(query)).toEqual({
      serviceable: true,
      codAvailable: false,
      etd: { minDays: 4, maxDays: 4 },
    })
  })

  it("gives no estimate when no courier states one", async () => {
    const { client: c } = client([login(), couriers([{ cod: 1, days: "" }])])
    expect(await c.serviceability(query)).toEqual({
      serviceable: true,
      codAvailable: true,
      etd: null,
    })
  })

  it("answers unserviceable on a 404 or an empty courier list, and caches that for six hours", async () => {
    const {
      client: c,
      cache,
      requests,
    } = client([
      login(),
      { status: 404, body: { message: "Oops! Invalid delivery pincode." } },
      couriers([]),
    ])

    expect(await c.serviceability(query)).toEqual({ serviceable: false })
    expect(cache.entries.get(serviceabilityCacheKey(query))?.ttlSeconds).toBe(
      SHIPROCKET_CACHE.serviceabilityTtlSeconds
    )
    expect(await c.serviceability({ ...query, deliveryPin: "794001" })).toEqual({
      serviceable: false,
    })
    expect(requests).toHaveLength(3)
  })

  it("serves a repeat from the cache without a request", async () => {
    const { client: c, requests } = client([login(), couriers([{ cod: 1, days: "3" }])])
    await c.serviceability(query)
    await c.serviceability(query)
    expect(requests).toHaveLength(2)
  })
})

// A 2xx with no courier list to read is no answer at all (ADR-189): an outage,
// so nothing is cached, prepaid goes on and cash on delivery waits, as
// for any other outage (04 D.5), never six hours of "we don't deliver there".
describe("an unreadable serviceability reply", () => {
  const lookup = (c: ReturnType<typeof client>["client"], mode: "prepaid" | "cod") =>
    lookupPincode(c, {
      pincode: query.deliveryPin,
      mode,
      pickupPin: query.pickupPin,
      holidays: [],
      now: new Date("2026-10-01T04:30:00Z"),
      dispatchDaysMax: 2,
    })

  it.each<[string, Scripted]>([
    ["a 200 with a page that is not JSON", { status: 200, text: "<html>Back soon</html>" }],
    ["a 200 with an empty object", { status: 200, body: {} }],
    ["a 204", { status: 204 }],
    ["a 200 whose body the timeout cuts off", { status: 200, stall: true }],
  ])("%s is an outage: nothing cached, prepaid fails open, COD fails closed", async (_, reply) => {
    const { client: c, cache, warnings } = client([reply, reply], { timeoutMs: 50 })
    await cache.set(SHIPROCKET_CACHE.token.key, "tok-cached", 100)
    await cache.set(
      postcodeCacheKey(query.deliveryPin),
      JSON.stringify({ state: "West Bengal", district: "Kolkata" }),
      100
    )

    expect(await lookup(c, "prepaid")).toMatchObject({
      serviceable: true,
      cod_available: false,
      cod_reason: "serviceability_unavailable",
      promise: null,
    })
    expect(await lookup(c, "cod")).toMatchObject({
      serviceable: false,
      cod_available: false,
      cod_reason: "serviceability_unavailable",
      promise: null,
    })
    expect(cache.entries.has(serviceabilityCacheKey(query))).toBe(false)
    expect(warnings).toEqual([
      `shiprocket serviceability unavailable ${reply.status}`,
      `shiprocket serviceability unavailable ${reply.status}`,
    ])
  })
})

describe("cache failures", () => {
  it("never become a false denial: the call goes to the API and the failure is logged with a fixed label", async () => {
    const {
      client: c,
      cache,
      warnings,
    } = client([
      login(),
      postcode("West Bengal", "Kolkata"),
      login(),
      couriers([{ cod: 1, days: "3" }]),
    ])
    cache.failing = true

    expect(await c.postcode("700029")).toEqual({ state: "West Bengal", district: "Kolkata" })
    expect(await c.serviceability(query)).toMatchObject({ serviceable: true })
    expect(warnings).toContain("shiprocket cache read failed")
    expect(warnings).toContain("shiprocket cache write failed")
    for (const line of warnings) expect(line).not.toContain("redis")
  })
})

// The shipment calls (04 F.3, T8.2; ADR-131), in the shapes of Shiprocket's
// published API collection: the adhoc order, the AWB, the pickup request,
// the label, the cancel and the pickup locations. A refusal carries
// Shiprocket's own words for the operator, and the log a fixed label only.

const courierOrder = {
  order_id: "AK-1042",
  order_date: "2026-10-06 11:30",
  pickup_location: "Para, Purulia",
  billing_customer_name: "Asha",
  billing_last_name: "Sen",
  billing_address: "12 Lake Road",
  billing_address_2: "Southern Avenue",
  billing_city: "Kolkata",
  billing_pincode: "700029",
  billing_state: "West Bengal",
  billing_country: "India",
  billing_email: "asha@example.com",
  billing_phone: "9876543210",
  shipping_is_billing: true,
  order_items: [
    {
      name: "Kantha saree",
      sku: "KANTHA-SAR-001",
      units: 1,
      selling_price: 2499,
      tax: 5,
      hsn: "5208",
    },
  ],
  payment_method: "COD",
  shipping_charges: 0,
  sub_total: 2499,
  length: 30,
  breadth: 20,
  height: 5,
  weight: 0.4,
  invoice_number: "AK/26-27/000001",
} as const

const authed = async (script: Scripted[]) => {
  const made = client(script)
  await made.cache.set(SHIPROCKET_CACHE.token.key, "tok-cached", 100)
  return made
}

const sent = (request: { url: URL; init: RequestInit }) => ({
  call: `${request.init.method} ${request.url.pathname}`,
  body: request.init.body === undefined ? undefined : JSON.parse(String(request.init.body)),
  authorization: new Headers(request.init.headers).get("authorization"),
})

describe("createOrder", () => {
  it("posts the adhoc order as given and answers Shiprocket's order and shipment ids as text", async () => {
    const { client: c, requests } = await authed([
      { status: 200, body: { order_id: 16161616, shipment_id: 15151515, status: "NEW" } },
    ])

    expect(await c.createOrder(courierOrder)).toEqual({
      orderId: "16161616",
      shipmentId: "15151515",
    })
    expect(sent(requests[0]!)).toEqual({
      call: "POST /shiprocket/orders/create/adhoc",
      body: courierOrder,
      authorization: "Bearer tok-cached",
    })
  })

  // The store's own case (ADR 0171): Shiprocket answers an order id it has had with the order it has.
  it("says when the order that Shiprocket answers with isn't a new one", async () => {
    const answered = (more: object): Scripted => ({
      status: 200,
      body: { order_id: 1, shipment_id: 2, ...more },
    })
    const { client: c } = await authed([
      answered({ status: "NEW", awb_code: "321055706540" }),
      answered({ status: "READY TO SHIP", awb_code: null }),
      answered({ status: "CANCELED", status_code: 5 }),
      answered({ status: "New", awb_code: null }),
      answered({ awb_code: "" }),
    ])
    const existed = []
    for (let n = 0; n < 5; n += 1) existed.push((await c.createOrder(courierOrder)).existed)
    expect(existed).toEqual([true, true, true, undefined, undefined])
  })

  it("is refused with Shiprocket's message and its first field error, and logs only a fixed label", async () => {
    const { client: c, warnings } = await authed([
      {
        status: 422,
        body: {
          message: "Oops! Invalid Data.",
          errors: { sub_total: ["The sub total field is required."] },
        },
      },
    ])

    const error = await c.createOrder(courierOrder).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ShiprocketError)
    expect(error).toMatchObject({
      kind: "refused",
      message: "Oops! Invalid Data. The sub total field is required.",
    })
    expect(warnings).toEqual(["shiprocket order refused 422"])
  })

  it("retries a transient failure once, like every call", async () => {
    const { client: c, requests } = await authed([
      { status: 502, body: {} },
      { status: 200, body: { order_id: 1, shipment_id: 2 } },
    ])
    expect(await c.createOrder(courierOrder)).toEqual({ orderId: "1", shipmentId: "2" })
    expect(requests).toHaveLength(2)
  })

  it("refreshes the token on a 401 and repeats the order once", async () => {
    const { client: c, requests } = await authed([
      { status: 401, body: {} },
      login("tok-2"),
      { status: 200, body: { order_id: 1, shipment_id: 2 } },
    ])
    await c.createOrder(courierOrder)
    expect(sent(requests[2]!).authorization).toBe("Bearer tok-2")
  })
})

describe("assignAwb", () => {
  it("asks for the shipment's AWB with the recommended courier and answers the AWB and courier", async () => {
    const { client: c, requests } = await authed([
      {
        status: 200,
        body: {
          awb_assign_status: 1,
          response: { data: { awb_code: "321055706540", courier_name: "Amazon Surface" } },
        },
      },
    ])

    expect(await c.assignAwb("15151515")).toEqual({
      awb: "321055706540",
      courierName: "Amazon Surface",
    })
    expect(sent(requests[0]!)).toMatchObject({
      call: "POST /shiprocket/courier/assign/awb",
      body: { shipment_id: 15151515 },
    })
  })

  it("is refused when Shiprocket answers without an AWB, in its own words", async () => {
    const { client: c } = await authed([
      {
        status: 200,
        body: {
          awb_assign_status: 0,
          response: { data: { awb_assign_error: "No courier serviceable for this shipment" } },
        },
      },
      { status: 400, body: { message: "Oops! Cannot reassign courier for this shipment." } },
    ])

    await expect(c.assignAwb("15151515")).rejects.toMatchObject({
      kind: "refused",
      message: "No courier serviceable for this shipment",
    })
    await expect(c.assignAwb("15151515")).rejects.toMatchObject({
      kind: "refused",
      message: "Oops! Cannot reassign courier for this shipment.",
    })
  })
})

describe("requestPickup", () => {
  it("requests the pickup of one shipment, passed as a list", async () => {
    const { client: c, requests } = await authed([
      {
        status: 200,
        body: { pickup_status: 1, response: { pickup_scheduled_date: "2026-10-07" } },
      },
    ])
    await c.requestPickup("15151515")
    expect(sent(requests[0]!)).toMatchObject({
      call: "POST /shiprocket/courier/generate/pickup",
      body: { shipment_id: [15151515] },
    })
  })

  it("is refused when the pickup is not booked", async () => {
    const { client: c } = await authed([
      {
        status: 200,
        body: { pickup_status: 0, response: { data: "Pickup could not be generated" } },
      },
    ])
    await expect(c.requestPickup("15151515")).rejects.toMatchObject({
      kind: "refused",
      message: "Pickup could not be generated",
    })
  })
})

describe("generateLabel", () => {
  it("generates the shipment's label and answers its URL", async () => {
    const { client: c, requests } = await authed([
      {
        status: 200,
        body: { label_created: 1, label_url: "https://labels.example/1.pdf", not_created: [] },
      },
    ])
    expect(await c.generateLabel("15151515")).toEqual({ labelUrl: "https://labels.example/1.pdf" })
    expect(sent(requests[0]!)).toMatchObject({
      call: "POST /shiprocket/courier/generate/label",
      body: { shipment_id: [15151515] },
    })
  })

  it("is refused when no label was created, in Shiprocket's words", async () => {
    const { client: c } = await authed([
      { status: 200, body: { label_created: 0, response: "No valid shipment ids to print label" } },
    ])
    await expect(c.generateLabel("15151515")).rejects.toMatchObject({
      kind: "refused",
      message: "No valid shipment ids to print label",
    })
  })
})

describe("cancelOrder", () => {
  it("cancels Shiprocket's order by its id, whatever 2xx it answers", async () => {
    const { client: c, requests } = await authed([{ status: 204 }])
    await c.cancelOrder("16161616")
    expect(sent(requests[0]!)).toMatchObject({
      call: "POST /shiprocket/orders/cancel",
      body: { ids: [16161616] },
    })
  })
})

describe("pickupLocations", () => {
  it("reads every pickup location with its nickname, address, state and PIN", async () => {
    const { client: c, requests } = await authed([
      {
        status: 200,
        body: {
          data: {
            shipping_address: [
              {
                id: 4984500,
                pickup_location: "Casa Moderna",
                address: "1900 GF, Sector 45",
                address_2: "near Park 1",
                city: "Gurgaon",
                state: "Haryana",
                country: "India",
                pin_code: "122003",
                phone: "9667667496",
              },
            ],
          },
        },
      },
    ])

    expect(await c.pickupLocations()).toEqual([
      {
        name: "Casa Moderna",
        address: "1900 GF, Sector 45",
        address_2: "near Park 1",
        city: "Gurgaon",
        state: "Haryana",
        pin_code: "122003",
      },
    ])
    expect(sent(requests[0]!)).toMatchObject({ call: "GET /shiprocket/settings/company/pickup" })
  })

  it("treats an answer without the list as the API being unavailable", async () => {
    const { client: c } = await authed([{ status: 404, body: { message: "404 Not Found" } }])
    await expect(c.pickupLocations()).rejects.toMatchObject({ kind: "unavailable" })
  })
})

describe("findOrder", () => {
  const listed = (orders: unknown[]): Scripted => ({ status: 200, body: { data: orders } })
  const order = (more: Record<string, unknown> = {}) => ({
    id: 16161616,
    channel_order_id: "AK-1042",
    status: "NEW",
    shipments: [{ id: 15151515, awb: "", pickup_scheduled_date: null, pickup_token_number: null }],
    ...more,
  })

  it("searches by our reference and answers the order, its shipment, its AWB and whether a pickup is booked", async () => {
    const { client: c, requests } = await authed([
      listed([
        order({
          shipments: [
            {
              id: 15151515,
              awb: "321055706540",
              pickup_scheduled_date: "2026-10-07 14:00:00",
              pickup_token_number: "Reference No: 1",
            },
          ],
        }),
      ]),
    ])

    expect(await c.findOrder("AK-1042")).toEqual({
      orderId: "16161616",
      shipmentId: "15151515",
      awb: "321055706540",
      pickupBooked: true,
    })
    expect(sent(requests[0]!).call).toBe("GET /shiprocket/orders")
    expect(requests[0]!.url.searchParams.get("search")).toBe("AK-1042")
  })

  it("answers an order without an AWB or pickup yet as such", async () => {
    const { client: c } = await authed([listed([order()])])
    expect(await c.findOrder("AK-1042")).toEqual({
      orderId: "16161616",
      shipmentId: "15151515",
      awb: null,
      pickupBooked: false,
    })
  })

  // The store's own case (ADR 0171): what tells a booking whose answer was lost from another's order.
  it("answers the order's way to pay, its total and its PIN code, whichever way Shiprocket writes them, and none it leaves out", async () => {
    const { client: c } = await authed([
      listed([order({ payment_method: "cod", total: "1598.00", customer_pincode: "700029" })]),
      listed([order({ payment_method: "Prepaid", total: 250.5, customer_pincode: 400001 })]),
      listed([order({ payment_method: "partial", total: "1,598", customer_pincode: "" })]),
      listed([order({ payment_method: null, total: null })]),
    ])
    const told = async () => {
      const { paymentMethod, total, pincode } = (await c.findOrder("AK-1042"))!
      return [paymentMethod, total, pincode]
    }
    expect(await told()).toEqual(["COD", 1598, "700029"])
    expect(await told()).toEqual(["Prepaid", 250.5, "400001"])
    expect(await told()).toEqual([undefined, undefined, undefined])
    expect(await told()).toEqual([undefined, undefined, undefined])
  })

  it("ignores a cancelled order, and another order the search matched, answering none", async () => {
    const { client: c } = await authed([
      listed([order({ status: "CANCELED" }), order({ id: 9, channel_order_id: "AK-10420" })]),
    ])
    expect(await c.findOrder("AK-1042")).toBeNull()
  })

  // The store's own cases (ADR 0171).
  it("answers its buyer and the minute it was placed, in either writing of a time, and none in another", async () => {
    const buyer = { customer_name: "Asha Sen", customer_phone: 9876543210 }
    const at = (channel_created_at: unknown) => listed([order({ ...buyer, channel_created_at })])
    const { client: c } = await authed([
      at("2026-10-06 11:30"),
      at("2026-10-06 11:30:45"),
      at("6 Oct 2026, 11:30 AM"),
      at("16 Dec 2026, 12:05 AM"),
      at("16 Dec 2026 12:05 PM"),
      at("10/06/2026 11:30"),
      at(null),
    ])
    const told = async () => (await c.findOrder("AK-1042"))!
    expect(await told()).toMatchObject({ name: "Asha Sen", phone: "9876543210" })
    const times = []
    for (let read = 0; read < 6; read += 1) times.push((await told()).placedAt)
    expect(times).toEqual([
      ...["2026-10-06 11:30", "2026-10-06 11:30", "2026-12-16 00:05", "2026-12-16 12:05"],
      ...[undefined, undefined],
    ])
  })

  it("answers every order under the reference, the cancelled ones and those without a shipment too, each with the order that its comment names", async () => {
    const id = "order_01MAHH7VWVXSEEZB5QG4ZMARJJ"
    const { client: c, requests } = await authed([
      listed([
        order({ id: 1, status: "CANCELED", shipments: [], comment: `Made for ${id}.` }),
        order({ id: 2, comment: "Reseller: Asha" }),
        order({ id: 3, channel_order_id: "AK-1042-2" }),
      ]),
    ])
    expect(await c.ordersUnder("AK-1042")).toEqual([
      expect.objectContaining({ orderId: "1", shipmentId: null, cancelled: true, madeFor: id }),
      expect.objectContaining({ orderId: "2", cancelled: false, madeFor: undefined }),
    ])
    // A page holds 15 unless it is asked for more.
    expect(requests[0]!.url.searchParams.get("per_page")).toBe("200")
  })

  it("takes no answer without a list for a reference that is free", async () => {
    const { client: c } = await authed([
      { status: 200, body: "<html>" },
      { status: 404, body: { message: "Not found" } },
    ])
    for (let read = 0; read < 2; read += 1) {
      await expect(c.ordersUnder("AK-1042")).rejects.toMatchObject({ kind: "unavailable" })
    }
  })

  it("says that an order is cancelled only when Shiprocket lists it so, under its id", async () => {
    const { client: c } = await authed([
      listed([order({ id: 7 }), order({ status: "CANCELED" })]),
      listed([order({ status: "CANCELLATION REQUESTED" })]),
      listed([order(), order({ id: 7, status: "CANCELED" })]),
      listed([]),
    ])
    const said = []
    for (let read = 0; read < 4; read += 1) said.push(await c.isCancelled("AK-1042", "16161616"))
    expect(said).toEqual([true, true, false, false])
  })

  it("takes no order whose cancellation is asked for", async () => {
    const { client: c } = await authed([listed([order({ status: "CANCELLATION REQUESTED" })])])
    expect(await c.findOrder("AK-1042")).toBeNull()
  })
})

// The store's own case: an AWB is Shiprocket's text, so it can't change the tracking page's path.
describe("trackingPageOf", () => {
  it("puts the AWB in Shiprocket's tracking page, encoded", () => {
    expect(trackingPageOf("321055706540")).toBe("https://shiprocket.co/tracking/321055706540")
    expect(trackingPageOf("1/../x?y#z")).toBe("https://shiprocket.co/tracking/1%2F..%2Fx%3Fy%23z")
  })
})

describe("trackingStatus", () => {
  const tracked = (shipments: unknown[]): Scripted => ({
    status: 200,
    body: {
      tracking_data: {
        track_status: 1,
        shipment_status: 7,
        shipment_track: shipments,
        shipment_track_activities: [],
        track_url: "https://shiprocket.co//tracking/321055706540",
      },
    },
  })

  it("reads the AWB's current status as the tracking API words it", async () => {
    const { client: c, requests } = await authed([
      tracked([{ awb_code: "321055706540", current_status: "Delivered", shipment_id: 1 }]),
    ])

    expect(await c.trackingStatus("321055706540")).toBe("Delivered")
    expect(sent(requests[0]!).call).toBe("GET /shiprocket/courier/track/awb/321055706540")
  })

  it("answers none when Shiprocket has no activity for the AWB yet, or does not know it", async () => {
    const { client: c } = await authed([
      {
        status: 200,
        body: {
          tracking_data: {
            track_status: 0,
            error:
              "Aahh! There is no activities found in our DB. Please have some patience it will be updated soon.",
          },
        },
      },
      { status: 404, body: { message: "404 Not Found", status_code: 404 } },
      tracked([{ awb_code: "999999999999", current_status: "Delivered" }]),
    ])

    expect(await c.trackingStatus("321055706540")).toBeNull()
    expect(await c.trackingStatus("321055706540")).toBeNull()
    expect(await c.trackingStatus("321055706540")).toBeNull()
  })

  it("treats any other refusal as the API being unavailable, after the one retry", async () => {
    const { client: c, warnings } = await authed([{ status: 503 }, { status: 503 }])

    await expect(c.trackingStatus("321055706540")).rejects.toMatchObject({ kind: "unavailable" })
    expect(warnings).toEqual([
      "shiprocket tracking retry after 503",
      "shiprocket tracking unavailable 503",
    ])
  })

  it("treats a 2xx with nothing to read as the API being unavailable, without a retry", async () => {
    for (const reply of [
      { status: 200, text: "<html>Back soon</html>" },
      { status: 200, body: {} },
      { status: 200, body: { tracking_data: { track_status: 1 } } },
      { status: 204 },
    ]) {
      const { client: c, requests, warnings } = await authed([reply])
      await expect(c.trackingStatus("321055706540")).rejects.toMatchObject({ kind: "unavailable" })
      expect(requests).toHaveLength(1)
      expect(warnings).toEqual([`shiprocket tracking unavailable ${reply.status}`])
    }
  })
})
