import { randomInt } from "node:crypto"

import {
  CLIENT_IP_HEADER,
  PincodeResponse,
  addCalendarDays,
  calendarDaysBetween,
  type PincodeDTO,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { RATE_LIMITS } from "../../src/lib/rate-limit"
import { redisClient } from "../../src/lib/redis"
import { READY_TO_SHIP_DISPATCH_DAYS_MAX } from "../../src/lib/serviceability"
import { SHIPROCKET_CACHE, type Serviceability } from "../../src/modules/shiprocket/client"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { courierCacheKeysOf, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"

jest.setTimeout(180_000)

// The old store's pincodes.spec.ts whole, but for two lines. GET /store/pincodes/:pincode end to
// end: the booted backend, Shiprocket's stand-in in the process (helpers/shiprocket.ts, whose
// answers the delivery PIN chooses, as the browser tests' fake's do), the real Redis for the kept
// answers and the rate limit, and the demo warehouse setup-store makes (pickup PIN 723155). The
// old store asked its fakes service, so its check that the service answers is the stand-in here.
// The keys of the PINs used are cleared first, so a run never inherits an earlier run's answers,
// and every run counts its rate limit on a fresh forwarded IP. A refusal's seconds to wait are its
// Retry-After header alone: this store's refusal body carries no details (ADR 0091). The last two
// cases are the store's own: the checkout's bag, and a bag's id sent in a request's body.

const KOLKATA = "700029"
const GUWAHATI = "781001"
const TURA = "794001"
const OUTAGE = "990503"
const THROTTLED = "990429"

// A fresh private-range IP per run: the limiter's window is a minute.

standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "pincodes",
  testSuite: ({ api, getContainer }) => {
    describe("GET /store/pincodes/:pincode", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      const redis = redisClient()

      const lookup = (pincode: string, query: string, extra: Record<string, string> = {}) =>
        api.get(`/store/pincodes/${pincode}${query}`, {
          headers: { ...headers, ...extra },
          validateStatus: () => true,
        })

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        headers = {
          "x-publishable-api-key": String(publishableKey),
          [CLIENT_IP_HEADER]: clientIp(),
        }

        await redis.del(
          SHIPROCKET_CACHE.token.key,
          ...[KOLKATA, GUWAHATI, TURA, OUTAGE, THROTTLED].flatMap(courierCacheKeysOf)
        )
      })

      afterAll(async () => {
        await redis.quit()
      })

      it("answers the state, district, serviceability, COD and a dated promise from the fake, and keeps both lookups as TTL keys", async () => {
        const { status, data } = await lookup(KOLKATA, "?mode=prepaid")

        expect(status).toBe(200)
        const body: PincodeDTO = PincodeResponse.parse(data)
        expect(body).toMatchObject({
          state_code: "in-wb",
          state_name: "West Bengal",
          district_suggestion: "Kolkata",
          serviceable: true,
          cod_available: true,
        })
        expect(body.promise).not.toBeNull()
        const { dispatch_by, window_start, window_end } = body.promise as NonNullable<
          PincodeDTO["promise"]
        >
        expect(dispatch_by < window_start).toBe(true)
        expect(window_start <= window_end).toBe(true)

        const [postcodeKey, serviceabilityKey] = courierCacheKeysOf(KOLKATA)
        expect(JSON.parse(String(await redis.get(postcodeKey)))).toEqual({
          state: "West Bengal",
          district: "Kolkata",
        })
        const postcodeTtl = await redis.ttl(postcodeKey)
        expect(postcodeTtl).toBeGreaterThan(SHIPROCKET_CACHE.postcodeTtlSeconds - 60)
        expect(postcodeTtl).toBeLessThanOrEqual(SHIPROCKET_CACHE.postcodeTtlSeconds)
        const serviceabilityTtl = await redis.ttl(serviceabilityKey)
        expect(serviceabilityTtl).toBeGreaterThan(SHIPROCKET_CACHE.serviceabilityTtlSeconds - 60)
        expect(serviceabilityTtl).toBeLessThanOrEqual(SHIPROCKET_CACHE.serviceabilityTtlSeconds)
        expect(await redis.ttl(SHIPROCKET_CACHE.token.key)).toBeGreaterThan(
          SHIPROCKET_CACHE.token.ttlSeconds - 60
        )
      })

      it("serves a repeated lookup from its Redis key: an answer changed in Redis is the answer served", async () => {
        const first = PincodeResponse.parse((await lookup(KOLKATA, "?mode=prepaid")).data)
        const dispatchBy = (first.promise as NonNullable<PincodeDTO["promise"]>).dispatch_by

        const changed: Serviceability = {
          serviceable: true,
          codAvailable: false,
          etd: { minDays: 9, maxDays: 9 },
        }
        const [, serviceabilityKey] = courierCacheKeysOf(KOLKATA)
        await redis.set(serviceabilityKey, JSON.stringify(changed), "KEEPTTL")

        const second = PincodeResponse.parse((await lookup(KOLKATA, "?mode=prepaid")).data)
        expect(second).toMatchObject({
          serviceable: true,
          cod_available: false,
          promise: {
            dispatch_by: dispatchBy,
            window_start: addCalendarDays(dispatchBy, 9),
            window_end: addCalendarDays(dispatchBy, 9 + 2),
          },
        })
      })

      it("fails open for prepaid and closed for COD when the courier API answers 503", async () => {
        const prepaid = await lookup(OUTAGE, "?mode=prepaid")
        expect(prepaid.status).toBe(200)
        expect(prepaid.data).toEqual({
          state_code: null,
          state_name: null,
          district_suggestion: null,
          serviceable: true,
          cod_available: false,
          cod_reason: "serviceability_unavailable",
          promise: null,
        })

        const cod = await lookup(OUTAGE, "?mode=cod")
        expect(cod.status).toBe(200)
        expect(cod.data).toMatchObject({ serviceable: false, cod_available: false, promise: null })
      })

      it("treats a courier API that keeps throttling like an outage", async () => {
        expect((await lookup(THROTTLED, "?mode=prepaid")).data).toMatchObject({
          serviceable: true,
          cod_available: false,
          promise: null,
        })
      })

      it("answers a known PIN no courier serves with its state and no promise", async () => {
        expect((await lookup(TURA, "?mode=prepaid")).data).toEqual({
          state_code: "in-ml",
          state_name: "Meghalaya",
          district_suggestion: "Tura",
          serviceable: false,
          cod_available: false,
          cod_reason: null,
          promise: null,
        })
      })

      it("answers a prepaid-only PIN as served without COD in either mode, so checkout can tell it from an unserved one", async () => {
        const prepaid = PincodeResponse.parse((await lookup(GUWAHATI, "?mode=prepaid")).data)
        const cod = PincodeResponse.parse((await lookup(GUWAHATI, "?mode=cod")).data)

        expect(prepaid).toMatchObject({
          state_code: "in-as",
          serviceable: true,
          cod_available: false,
          cod_reason: "cod_unavailable_at_pincode",
        })
        expect(prepaid.promise).not.toBeNull()
        expect(cod).toEqual(prepaid)
      })

      it("counts a made-to-order piece's own dispatch lead time when its variant is asked about, and passes over a hidden piece's", async () => {
        const fixture = await catalogFixture(container)
        const madeToOrder = await createPiece(container, fixture, {
          handle: "made-to-order-saree",
          title: "Made-to-order Kantha saree",
          sku: "KANTHA-SAR-101",
          price: 5200,
          details: { stock_nature: "made_to_order", dispatch_days_min: 21, dispatch_days_max: 28 },
        })
        const draft = await createPiece(container, fixture, {
          handle: "draft-made-to-order-saree",
          title: "Draft made-to-order Kantha saree",
          sku: "KANTHA-SAR-102",
          price: 5200,
          status: "draft",
          details: { stock_nature: "made_to_order", dispatch_days_min: 21, dispatch_days_max: 28 },
        })

        const promiseOf = async (query: string) => {
          const { status, data } = await lookup(KOLKATA, query)
          expect(status).toBe(200)
          const body = PincodeResponse.parse(data)
          return body.promise as NonNullable<PincodeDTO["promise"]>
        }
        const ready = await promiseOf("?mode=prepaid")
        const later = await promiseOf(`?mode=prepaid&variant_id=${madeToOrder.variant_id}`)
        // 26 more dispatch days than the ready-to-ship lead time: at least
        // 26 calendar days later, and at most that plus the Sundays and
        // holidays they step over.
        const extra = calendarDaysBetween(ready.dispatch_by, later.dispatch_by)
        expect(extra).toBeGreaterThanOrEqual(28 - READY_TO_SHIP_DISPATCH_DAYS_MAX)
        expect(extra).toBeLessThanOrEqual(28 - READY_TO_SHIP_DISPATCH_DAYS_MAX + 8)
        expect(calendarDaysBetween(later.dispatch_by, later.window_start)).toBe(
          calendarDaysBetween(ready.dispatch_by, ready.window_start)
        )

        // A draft is no shown piece: its variant changes nothing.
        expect(await promiseOf(`?mode=prepaid&variant_id=${draft.variant_id}`)).toEqual(ready)
        expect(
          await promiseOf(
            `?mode=prepaid&variant_id=${madeToOrder.variant_id}&variant_id=${draft.variant_id}`
          )
        ).toEqual(later)
      })

      it("skips a dispatch holiday the operator saves in the store metadata through Admin's store route, as the editor saves it", async () => {
        const operator = { headers: await signInOperator(container, api) }
        const { data } = await api.get("/admin/stores?fields=id,metadata", operator)
        const [{ id, metadata: opened }] = data.stores as {
          id: string
          metadata: Record<string, unknown>
        }[]
        expect(opened).toMatchObject({ v: 3, dispatch_holidays: "" })
        const promiseOf = async () =>
          PincodeResponse.parse((await lookup(KOLKATA, "?mode=prepaid")).data)
            .promise as NonNullable<PincodeDTO["promise"]>
        const before = await promiseOf()

        try {
          // The editor saves the whole metadata, the holidays as the line the
          // operator typed, here with a typo beside the closure.
          await api.post(
            `/admin/stores/${id}`,
            { metadata: { ...opened, dispatch_holidays: `${before.dispatch_by}, 9 November` } },
            operator
          )
          const after = await promiseOf()

          // The closed day is passed over to the next day the store
          // dispatches on, Monday to Saturday, and the window moves with it.
          const next = addCalendarDays(before.dispatch_by, 1)
          const sunday = new Date(`${next}T00:00:00Z`).getUTCDay() === 0
          expect(after.dispatch_by).toBe(sunday ? addCalendarDays(next, 1) : next)
          expect(calendarDaysBetween(after.dispatch_by, after.window_start)).toBe(
            calendarDaysBetween(before.dispatch_by, before.window_start)
          )
        } finally {
          await api.post(`/admin/stores/${id}`, { metadata: opened }, operator)
        }
      })

      it("refuses a malformed PIN, mode or variant list with 400", async () => {
        expect((await lookup("12345", "?mode=prepaid")).status).toBe(400)
        expect((await lookup(KOLKATA, "")).status).toBe(400)
        expect((await lookup(KOLKATA, "?mode=upi")).status).toBe(400)
        expect((await lookup(KOLKATA, "?mode=prepaid&variant_id=")).status).toBe(400)
      })

      it("rate-limits each forwarded IP at the pincode row of 04 D.7", async () => {
        const ip = clientIp()
        const { limit } = RATE_LIMITS["pincode_lookup:ip"]
        for (let hit = 1; hit <= limit; hit += 1) {
          const { status } = await lookup(KOLKATA, "?mode=prepaid", { [CLIENT_IP_HEADER]: ip })
          expect(status).toBe(200)
        }

        const refused = await lookup(KOLKATA, "?mode=prepaid", { [CLIENT_IP_HEADER]: ip })
        expect(refused.status).toBe(429)
        expect(refused.data).toMatchObject({ code: "rate_limited" })
        expect(Number(refused.headers["retry-after"])).toBeGreaterThanOrEqual(1)

        expect(
          (await lookup(KOLKATA, "?mode=prepaid", { [CLIENT_IP_HEADER]: clientIp() })).status
        ).toBe(200)
      })

      it("counts an IPv6 client by its /56 network, so rotating the addresses inside it still reaches 429", async () => {
        // A fresh /56 of the documentation range per run, 2001:db8:<group>:<byte>00::/56, and a
        // new address in it on every hit: the fourth group's low byte and the interface ID change.
        const group = randomInt(0, 0x10000).toString(16)
        const byte = randomInt(0, 0x100)
        const address = (hit: number, network = byte) =>
          `2001:db8:${group}:${((network << 8) | (hit % 0x100)).toString(16)}::${hit.toString(16)}`
        const { limit } = RATE_LIMITS["pincode_lookup:ip"]
        for (let hit = 1; hit <= limit; hit += 1) {
          const { status } = await lookup(KOLKATA, "?mode=prepaid", {
            [CLIENT_IP_HEADER]: address(hit),
          })
          expect(status).toBe(200)
        }

        const refused = await lookup(KOLKATA, "?mode=prepaid", {
          [CLIENT_IP_HEADER]: address(limit + 1),
        })
        expect(refused.status).toBe(429)
        expect(refused.data).toMatchObject({ code: "rate_limited" })

        const neighbour = address(limit + 1, (byte + 1) % 0x100)
        expect(
          (await lookup(KOLKATA, "?mode=prepaid", { [CLIENT_IP_HEADER]: neighbour })).status
        ).toBe(200)
      })

      it("judges a bag's cash on delivery by the cash offer over its total, and answers 404 for another account's bag", async () => {
        const fixture = await catalogFixture(container)
        const piece = await createPiece(container, fixture, {
          handle: "bagged-kantha-saree",
          title: "Bagged Kantha saree",
          sku: "KANTHA-SAR-103",
          price: 5200,
        })
        const { data } = await api.get("/store/regions", { headers })
        const owner = await accountHolder(api, headers)
        const items = [{ variant_id: piece.variant_id, quantity: 1 }]
        const { data: created } = await api.post(
          "/store/carts",
          { region_id: data.regions[0].id, items },
          { headers: { ...headers, ...owner } }
        )
        const query = `?mode=cod&cart_id=${created.cart.id}`

        expect((await lookup(KOLKATA, query, owner)).data).toMatchObject({
          serviceable: true,
          cod_available: false,
          cod_reason: "order_over_limit",
        })
        const stranger = await accountHolder(api, headers)
        expect((await lookup(KOLKATA, query, stranger)).status).toBe(404)
      })

      it("reads the bag from the query alone: a cart_id in the body neither passes the check nor skips it", async () => {
        const fixture = await catalogFixture(container)
        const piece = await createPiece(container, fixture, {
          handle: "bodied-kantha-saree",
          title: "Bodied Kantha saree",
          sku: "KANTHA-SAR-104",
          price: 5200,
        })
        const { data } = await api.get("/store/regions", { headers })
        const region_id: string = data.regions[0].id
        const owner = await accountHolder(api, headers)
        const items = [{ variant_id: piece.variant_id, quantity: 1 }]
        const { data: owned } = await api.post(
          "/store/carts",
          { region_id, items },
          { headers: { ...headers, ...owner } }
        )
        // The stranger's own bag before Sign in, which any caller may name.
        const { data: guest } = await api.post("/store/carts", { region_id }, { headers })
        const stranger = await accountHolder(api, headers)

        for (const cart_id of [guest.cart.id, 0]) {
          const answer = await api.get(
            `/store/pincodes/${KOLKATA}?mode=cod&cart_id=${owned.cart.id}`,
            {
              headers: { ...headers, ...stranger },
              data: { cart_id },
              validateStatus: () => true,
            }
          )
          expect(answer.status).toBe(404)
        }
      })
    })
  },
})
