import { randomUUID } from "node:crypto"

import {
  AvailabilityResponse,
  BUSINESS,
  CASH_ON_DELIVERY,
  CLIENT_IP_HEADER,
  PAYMENT_HOLD_MINUTES,
  PAYMENT_PROVIDER_IDS,
  PaymentAttemptResponse,
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
  readCartMeta,
  toPaise,
  toRupees,
  type ErrorCode,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
  updateRegionsWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { redisClient } from "../../src/lib/redis"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import { SETTLE_WINDOW_HOURS, attemptAnswer } from "../../src/modules/checkout/attempt"
import { holdLinesOf, underInventoryLocks } from "../../src/modules/checkout/holds"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { setupStore } from "../../src/scripts/setup-store"
import captureCodOnDelivery from "../../src/subscribers/capture-cod-on-delivery"
import { settlePaymentAttemptWorkflow } from "../../src/workflows/checkout/settle-payment-attempt"
import { startPaymentAttemptWorkflow } from "../../src/workflows/checkout/start-payment-attempt"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
  type PieceOptions,
} from "../helpers/catalog"
import { signInOperator } from "../helpers/admin"
import { checkoutAddress } from "../helpers/address"
import { holdLock } from "../helpers/locks"
import { standInRazorpay } from "../helpers/razorpay"
import { courierCacheKeysOf, standInShiprocket } from "../helpers/shiprocket"
import { PASSING_TOKEN, REFUSED_TOKEN, answerSiteverify } from "../helpers/turnstile"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"

jest.setTimeout(300_000)

// The payment attempt and its hold end to end (04 T6.2, T6.3, D.5; 03 §5.3;
// ADR-16, ADR-118, ADR-119): the booted backend with Medusa's own cart
// routes, the Shiprocket fake behind SHIPROCKET_API_BASE_URL
// (tests/fakes/shiprocket, scenarios by delivery PIN), Cloudflare's
// siteverify answered in-process as its test secret answers (the turnstile
// helper), the real Redis for the locks and the rate limits, and the
// injectable clock of src/lib/clock.ts, which every deadline reads, so a
// hold's ten minutes pass in one call. A prepaid start holds the pieces and
// creates the attempt's order at the Razorpay fake behind
// RAZORPAY_API_BASE_URL (tests/fakes/razorpay), where a row that completes
// a prepaid cart pays it first. A cash-on-delivery placement holds and
// settles in one request with the in-repo `cod` provider. The settle paths
// that need time between the two halves (a late payment, a cart mutation
// while settling) hold a cash-on-delivery attempt through the start workflow
// alone, as placement's first half does, and settle it later; the rows that
// need a Razorpay payment or a webhook are razorpay.spec.ts's, and the
// reconciler's are T6.6's. Each
// test holds pieces of its own or lets the clock pass the deadline, so no
// hold leaks into the next. The courier client caches its answers in Redis
// for hours, and the pincodes suite plants answers of its own, so the keys
// of the PINs used here are cleared first.
//
// The old file, with what pins the old store's implementation changed (ADR 0137). Razorpay and
// Shiprocket are stand-ins in the process (ADR 0118), and the clock is the checkout module's. A
// shopper's own session says whose cart it is (ADR 0098): no cart header, and every call about a
// bag carries its account's token, so `bag` keeps each bag's caller. The start's body carries the
// total the page shows. The attempt's order is `{ id }`, with no token: only an account checks out,
// and the order's link is the emails' (ADR 0145). The bare-id case asks the confirm route too,
// which answers the same account alone. A cash refusal answers its own code, as the store's cash
// rule names it (ADR 0100).

const KOLKATA = "700029"
const KOLKATA_NEXT_DOOR = "700030"
const DELHI = "110001"
const OUTAGE = "990503"
const TURA = "794001"
const GUWAHATI = "781001"
const MINUTE_MS = 60_000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const PROVIDERS = [PAYMENT_PROVIDER_IDS.razorpay, PAYMENT_PROVIDER_IDS.cod]

// Every request to Razorpay goes to this stand-in, and Shiprocket's to the next.
const razorpay = standInRazorpay()
standInShiprocket()

type Caller = { headers: Record<string, string> }

// What the tests read of an order's payments and lines through Query. A fresh clone has no
// generated Query types (check:clean), so Query answers these untyped, and the callbacks name
// the fields they read.
type PaymentRow = Readonly<{
  id: string
  provider_id: string
  amount: unknown
  data: unknown
  captured_at?: unknown
  captures?: readonly unknown[] | null
  refunds?: readonly (Readonly<{ note?: string | null }> | null)[] | null
}> | null
type CollectionRow = Readonly<{ payments?: readonly PaymentRow[] | null }> | null
type LineRow = Readonly<{ variant_id?: string | null }> | null
/** What the HTTP client's error says of a refused request. */
type HttpError = {
  config?: { method?: string; url?: string }
  response?: { status?: number; data?: unknown }
}

medusaIntegrationTestRunner({
  moduleName: "checkout",
  testSuite: ({ api, getContainer }) => {
    describe("a payment attempt and its hold", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let headers: Record<string, string>
      let regionId: string
      let fixture: CatalogFixture
      let current = new Date("2026-10-05T04:30:00.000Z")
      let restoreClock: () => void
      let restoreSiteverify: () => void

      const advance = (minutes: number) => {
        current = new Date(current.getTime() + minutes * MINUTE_MS)
      }

      // Each bag's caller: the account that holds it.
      const callers = new Map<string, Caller>()
      const as = (cartId: string): Caller => callers.get(cartId) ?? { headers }
      // One account for each email, signed in once.
      const accounts = new Map<string, Promise<Record<string, string>>>()
      const moveBag = async (cartId: string, email: string) => {
        if (!accounts.has(email)) accounts.set(email, accountHolder(api, headers, email))
        const caller = { headers: { ...headers, ...(await accounts.get(email)!) } }
        const moved = await api.post(
          `/store/carts/${cartId}/customer`,
          {},
          {
            ...caller,
            validateStatus: () => true,
          }
        )
        expect(moved.status).toBe(200)
        callers.set(cartId, caller)
      }

      type Line = { piece: CreatedPiece; quantity?: number }
      type BagOptions = {
        lines: Line[]
        email?: string
        phone?: string
        pin?: string
        province?: string
        withoutDelivery?: boolean
      }

      // The delivery address as the storefront's one address action writes
      // it, whole every time (04 C.9): a partial update would replace it. The
      // checkout's own shape, the only one the backend takes (ADR 0099).
      const address = (overrides: Record<string, string> = {}) =>
        checkoutAddress({ postal_code: KOLKATA, ...overrides })

      // A bag ready for payment through Medusa's own routes: pieces, the
      // account of its email signed in, the address with the phone, and
      // Standard delivery, as the storefront leaves it.
      async function bag(options: BagOptions): Promise<string> {
        const who = shopper()
        const { data: created } = await api.post(
          "/store/carts",
          { region_id: regionId },
          { headers }
        )
        const cartId: string = created.cart.id
        await moveBag(cartId, options.email ?? who.email)
        for (const { piece, quantity } of options.lines) {
          await api.post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: piece.variant_id, quantity: quantity ?? 1 },
            as(cartId)
          )
        }
        await api.post(
          `/store/carts/${cartId}`,
          {
            shipping_address: address({
              province: options.province ?? "in-wb",
              postal_code: options.pin ?? KOLKATA,
              phone: options.phone ?? who.phone,
            }),
          },
          as(cartId)
        )
        if (!options.withoutDelivery) {
          const { data: listing } = await api.get(
            `/store/shipping-options?cart_id=${cartId}`,
            as(cartId)
          )
          await api.post(
            `/store/carts/${cartId}/shipping-methods`,
            { option_id: listing.shipping_options[0].id },
            as(cartId)
          )
        }
        return cartId
      }

      /** The total the checkout page shows for the bag, in paise. */
      const shownTotal = async (cartId: string) => toPaise(Number((await cartOf(cartId)).total))

      // The storefront's server action: the caller's session, the edge's IP,
      // the total the page shows and, for cash on delivery, the widget's
      // token, which a prepaid start carries too and ignores.
      const start = async (
        cartId: string,
        provider: PaymentProvider = "razorpay",
        extra: Record<string, string> = {},
        caller: Caller = as(cartId)
      ) =>
        api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider, total_paise: await shownTotal(cartId) },
          {
            headers: {
              ...caller.headers,
              [CLIENT_IP_HEADER]: clientIp(),
              [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
              ...extra,
            },
            validateStatus: () => true,
          }
        )
      const started = async (cartId: string, provider: PaymentProvider = "razorpay") => {
        const response = await start(cartId, provider)
        expect(response.status).toBe(200)
        return PaymentAttemptResponse.parse(response.data)
      }
      const placed = (cartId: string) => started(cartId, "cod")
      // The shopper pays the attempt's Razorpay order at the stand-in.
      const paid = async (
        attempt: { attempt_id: string },
        status: "captured" | "authorized" = "captured"
      ) => {
        const { razorpay_order_id } = await row(attempt.attempt_id)
        razorpay.pay({ order_id: String(razorpay_order_id), status })
      }
      // The first half of a cash-on-delivery placement, the hold, for the
      // settle paths that need time between the start and the settle.
      const heldForCod = async (cartId: string) => {
        const { result } = await startPaymentAttemptWorkflow(container).run({
          input: { cart_id: cartId, provider: "cod", total_paise: await shownTotal(cartId) },
        })
        return attemptAnswer(result.attempt)
      }
      // The attempt as its read route answers the bag's own account.
      const read = (attemptId: string, cartId: string) =>
        api.get(`/store/payment-attempts/${attemptId}`, {
          headers: { ...as(cartId).headers, [CLIENT_IP_HEADER]: clientIp() },
          validateStatus: () => true,
        })
      const confirm = (attemptId: string, caller: Caller) =>
        api.post(
          `/store/payment-attempts/${attemptId}/confirm`,
          {},
          {
            headers: { ...caller.headers, [CLIENT_IP_HEADER]: clientIp() },
            validateStatus: () => true,
          }
        )
      const availability = async (variantIds: string[], cartId?: string) => {
        const query = variantIds.map((id) => `variant_id=${id}`).join("&")
        const { data } = await api.get(
          `/store/availability?${query}${cartId ? `&cart_id=${cartId}` : ""}`,
          cartId ? as(cartId) : { headers }
        )
        return AvailabilityResponse.parse(data).variants
      }
      const row = async (attemptId: string) =>
        (await checkout.listPaymentAttempts({ id: attemptId }))[0]!
      const settle = async (attemptId: string) =>
        (
          await settlePaymentAttemptWorkflow(container).run({
            input: { attempt_id: attemptId, place_cod_order: true },
          })
        ).result.attempt
      const cartOf = async (cartId: string) =>
        (
          await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "cart",
            fields: ["id", "metadata", "completed_at", "total"],
            filters: { id: cartId },
          })
        ).data[0]!
      const orderOf = async (cartId: string) =>
        (
          await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order_cart",
            fields: ["order_id", "order.display_id", "order.metadata", "order.items.variant_id"],
            filters: { cart_id: cartId },
          })
        ).data[0]
      const paymentsOf = async (orderId: string) =>
        (
          await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: [
              "payment_collections.payments.id",
              "payment_collections.payments.provider_id",
              "payment_collections.payments.amount",
              "payment_collections.payments.data",
              "payment_collections.payments.captured_at",
              "payment_collections.payments.captures.id",
              "payment_collections.payments.refunds.note",
            ],
            filters: { id: orderId },
          })
        ).data[0]!.payment_collections!.flatMap(
          (collection: CollectionRow) => collection?.payments ?? []
        )
      // Each test's own pieces, published and shown: a SKU in the craft's
      // series, so the gate passes them and the availability route serves
      // them.
      let pieces = 0
      const oneOfAKind = (
        suffix: string,
        stocked = 1,
        overrides: Pick<Partial<PieceOptions>, "price" | "details"> = {}
      ) =>
        createPiece(container, fixture, {
          handle: `piece-${suffix}`,
          title: `Piece ${suffix}`,
          sku: `KANTHA-SAR-${String((pieces += 1)).padStart(3, "0")}`,
          price: overrides.price ?? 1499,
          stocked,
          details: {
            stock_nature: stocked === 1 ? "one_of_a_kind" : "small_batch",
            ...overrides.details,
          },
        })

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        restoreClock = overrideClock(() => current)
        restoreSiteverify = answerSiteverify()
        await redisClient().del(
          ...[KOLKATA, KOLKATA_NEXT_DOOR, DELHI, OUTAGE, TURA, GUWAHATI].flatMap(courierCacheKeysOf)
        )
        // An answer the setup didn't expect fails the test in words: the HTTP client's own error
        // holds its request and response, which Jest's worker can't pass to the runner.
        api.interceptors.response.use(undefined, (error: HttpError) =>
          Promise.reject(
            new Error(
              `${error.config?.method} ${error.config?.url} answered ${error.response?.status}: ` +
                JSON.stringify(error.response?.data)
            )
          )
        )
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id
        // The attempt creates its session with the provider the module maps
        // each way of paying to, which setup-store enables on the region.
        fixture = await catalogFixture(container)
      })

      afterAll(async () => {
        restoreClock()
        restoreSiteverify()
      })

      // Every hold of a test lapses before the next test starts.
      afterEach(() => {
        advance(PAYMENT_HOLD_MINUTES + 1)
      })

      it("holds the bag's pieces for ten minutes, freezes the promise on the cart and reserves nothing", async () => {
        const stole = await oneOfAKind("hold")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const cart = await cartOf(cartId)

        const attempt = await started(cartId, "razorpay")
        expect(attempt).toMatchObject({
          provider: "razorpay",
          status: "active",
          end_reason: null,
          late: false,
          order: null,
          amount_paise: toPaise(Number(cart.total)),
        })
        expect(new Date(attempt.expires_at).getTime()).toBe(
          current.getTime() + PAYMENT_HOLD_MINUTES * MINUTE_MS
        )

        const stored = await row(attempt.attempt_id)
        expect(stored).toMatchObject({
          cart_id: cartId,
          status: "active",
          hold_lines: { lines: [{ inventory_item_id: stole.inventory_item_id, quantity: 1 }] },
          payment_session_id: expect.stringMatching(/^payses_/),
        })

        // The attempt id and the promise ride on the cart to the order.
        const meta = readCartMeta((await cartOf(cartId)).metadata)
        expect(meta).toMatchObject({ v: 1, attempt_id: attempt.attempt_id })
        expect(meta?.promise).toMatchObject({
          dispatch_by: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          computed_at: current.toISOString(),
        })

        // A hold is not a reservation (04 binding fact 7).
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: reservations } = await query.graph({
          entity: "reservation",
          fields: ["id"],
          filters: { inventory_item_id: stole.inventory_item_id },
        })
        expect(reservations).toEqual([])

        const { status, data } = await read(attempt.attempt_id, cartId)
        expect(status).toBe(200)
        expect(PaymentAttemptResponse.parse(data)).toEqual(attempt)
      })

      it("returns the same attempt with the same deadline on a repeated start, and a fresh one once the deadline passed", async () => {
        const stole = await oneOfAKind("repeat")
        const cartId = await bag({ lines: [{ piece: stole }] })

        const first = await started(cartId)
        advance(3)
        const again = await started(cartId)
        expect(again).toEqual(first)

        advance(PAYMENT_HOLD_MINUTES)
        const fresh = await started(cartId)
        expect(fresh.attempt_id).not.toBe(first.attempt_id)
        expect(new Date(fresh.expires_at).getTime()).toBe(
          current.getTime() + PAYMENT_HOLD_MINUTES * MINUTE_MS
        )
        expect(await row(first.attempt_id)).toMatchObject({
          status: "expired",
          end_reason: "lapsed",
        })
      })

      it("lets one of two shoppers pressing Pay for the last piece at once hold it; the other is temporarily reserved", async () => {
        const stole = await oneOfAKind("race")
        const [mine, theirs] = await Promise.all([
          bag({ lines: [{ piece: stole }] }),
          bag({ lines: [{ piece: stole }] }),
        ])

        const results = await Promise.all([start(mine), start(theirs)])
        const statuses = results.map((result) => result.status).sort()
        expect(statuses).toEqual([200, 400])
        const refused = results.find((result) => result.status === 400)!
        expect(refused.data).toMatchObject({
          code: "temporarily_reserved",
          message: customerMessage("temporarily_reserved"),
        })
        const holder = results[0]!.status === 200 ? mine : theirs
        const competitor = holder === mine ? theirs : mine

        // The holder sees their own hold as available; everyone else sees
        // the piece temporarily reserved, and sold out it is not.
        expect(await availability([stole.variant_id], holder)).toEqual([
          { variant_id: stole.variant_id, state: "in_stock", available_quantity: 1 },
        ])
        expect(await availability([stole.variant_id], competitor)).toEqual([
          { variant_id: stole.variant_id, state: "temporarily_reserved", available_quantity: 0 },
        ])
        expect(await availability([stole.variant_id])).toEqual([
          { variant_id: stole.variant_id, state: "temporarily_reserved", available_quantity: 0 },
        ])

        // Only one attempt holds the piece; the refused start left none; and
        // two bags with the same piece, one of them held, reserve nothing.
        const attempts = await checkout.listPaymentAttempts({ cart_id: [mine, theirs] })
        expect(attempts).toHaveLength(1)
        const { data: reservations } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({
            entity: "reservation",
            fields: ["id"],
            filters: { inventory_item_id: stole.inventory_item_id },
          })
        expect(reservations).toEqual([])

        // Once the hold lapses, the competitor can hold the piece.
        advance(PAYMENT_HOLD_MINUTES + 1)
        expect(await availability([stole.variant_id], competitor)).toEqual([
          { variant_id: stole.variant_id, state: "in_stock", available_quantity: 1 },
        ])
        expect((await start(competitor)).status).toBe(200)
      })

      // Medusa's own Redis lock, asked for two pieces, takes each as it frees and keeps it while it
      // waits for the other. Shoppers who wait for the same two then hold one each, and none gets
      // both. The store's provider takes them in turn (ADR 0167).
      it("holds the same two pieces for every shopper pressing Pay at once, while there are enough", async () => {
        const pieces = [await oneOfAKind("both-first", 4), await oneOfAKind("both-second", 4)]
        const lines = pieces.map((piece) => ({ piece }))
        const bags = await Promise.all([1, 2, 3, 4].map(() => bag({ lines })))

        // Another shopper's hold, still being written, keeps the four waiting for both pieces.
        const keys = pieces.map((piece) => piece.inventory_item_id)
        const release = await holdLock(container, keys)
        const pressing = Promise.all(bags.map((cartId) => start(cartId)))
        await sleep(1_000)
        const releasedAt = Date.now()
        await release()

        const answers = await pressing
        expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200])
        // Medusa gives up a lock it has waited 5 seconds for.
        expect(Date.now() - releasedAt).toBeLessThan(3_500)
        for (const { data } of answers) {
          const { hold_lines } = await row(PaymentAttemptResponse.parse(data).attempt_id)
          expect(
            holdLinesOf(hold_lines)
              .map((line) => line.inventory_item_id)
              .sort()
          ).toEqual([...keys].sort())
        }
      })

      it("keeps no piece from the next shopper after a Pay that gave up on another piece", async () => {
        const free = await oneOfAKind("other-piece")
        const busy = await oneOfAKind("busy-piece")
        const both = await bag({ lines: [{ piece: free }, { piece: busy }] })
        const next = await bag({ lines: [{ piece: free }] })

        const release = await holdLock(container, busy.inventory_item_id)
        try {
          expect((await start(both)).status).toBe(409)
          expect((await start(next)).status).toBe(200)
        } finally {
          await release()
        }
      })

      // Medusa's reservation for an order names its pieces' keys together, and the store's hold names
      // the same ones. Both must take them in one order, or each could end up with one.
      it("takes the pieces' keys beside a reservation of Medusa's that comes in the same instant, and neither waits out the lock", async () => {
        const keys = [`iitem_${randomUUID()}`, `iitem_${randomUUID()}`].sort()
        const needs = keys.map((inventory_item_id) => ({
          inventory_item_id,
          quantity: 1,
          allow_backorder: false,
        }))
        const locking = container.resolve(Modules.LOCKING)
        let inside = 0
        const alone = async () => {
          inside += 1
          expect(inside).toBe(1)
          await sleep(20)
          inside -= 1
        }
        const startedAt = Date.now()
        await Promise.all([
          underInventoryLocks(container, needs, alone),
          // What reserveInventoryStep calls.
          locking.execute(keys, alone),
        ])
        expect(Date.now() - startedAt).toBeLessThan(3_500)
      })

      // Every order reserves its pieces through Medusa's own step, under the same keys (ADR 0167).
      // The shoppers meet there while another's hold is still being written.
      type Answer = { status: number; data: unknown }
      const allAtOnce = async (pieces: CreatedPiece[], requests: () => Promise<Answer>[]) => {
        const keys = pieces.map((piece) => piece.inventory_item_id)
        const release = await holdLock(container, keys)
        const answering = Promise.all(requests())
        await sleep(1_500)
        await release()
        return answering
      }
      /** The orders that the answers name, each once. */
      const ordersIn = (answers: Answer[]) =>
        new Set(answers.map(({ data }) => PaymentAttemptResponse.parse(data).order?.id))
      const reservedOf = async (pieces: CreatedPiece[]) => {
        const ids = pieces.map((piece) => piece.inventory_item_id)
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "inventory_level",
          fields: ["inventory_item_id", "reserved_quantity"],
          filters: { inventory_item_id: ids },
        })
        return ids.map((id) =>
          Number(data.find((level) => level.inventory_item_id === id)?.reserved_quantity)
        )
      }

      it("places every cash order that shoppers press at once for the same two pieces, while there are enough", async () => {
        // Eight of each: while an order is made it counts twice, as its hold and as its reservation.
        const pieces = [await oneOfAKind("cash-first", 8), await oneOfAKind("cash-second", 8)]
        const lines = pieces.map((piece) => ({ piece }))
        const bags = await Promise.all([1, 2, 3, 4].map(() => bag({ lines })))

        const answers = await allAtOnce(pieces, () => bags.map((cartId) => start(cartId, "cod")))
        expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200])
        const orders = ordersIn(answers)
        expect(orders.size).toBe(4)
        expect(orders).not.toContain(undefined)
        expect(await reservedOf(pieces)).toEqual([4, 4])
      })

      /** Pays for a bag of each of these pieces, confirms every payment at once, and answers what came of them. */
      const confirmedAtOnce = async (bagsOf: CreatedPiece[][]) => {
        const payments: { attemptId: string; caller: Caller }[] = []
        for (const pieces of bagsOf) {
          const cartId = await bag({ lines: pieces.map((piece) => ({ piece })) })
          const attempt = await started(cartId)
          await paid(attempt)
          payments.push({ attemptId: attempt.attempt_id, caller: as(cartId) })
        }
        const answers = await allAtOnce([...new Set(bagsOf.flat())], () =>
          payments.map(({ attemptId, caller }) => confirm(attemptId, caller))
        )
        const statuses = answers.map(({ data }) => PaymentAttemptResponse.parse(data).status)
        return { statuses, orders: ordersIn(answers).size }
      }

      it("makes an order of every payment confirmed at once for the same two pieces, while there are enough", async () => {
        const both = [await oneOfAKind("paid-first", 4), await oneOfAKind("paid-second", 4)]
        expect(await confirmedAtOnce([both, both, both, both])).toEqual({
          statuses: ["converted", "converted", "converted", "converted"],
          orders: 4,
        })
        expect(await reservedOf(both)).toEqual([4, 4])
      })

      it("makes an order of every payment confirmed at once for bags that share only some of their pieces", async () => {
        const first = await oneOfAKind("shared-first", 4)
        const second = await oneOfAKind("shared-second", 4)
        const third = await oneOfAKind("shared-third", 4)
        const pairs = [
          [first, second],
          [second, third],
          [third, first],
        ]
        expect(await confirmedAtOnce([...pairs, ...pairs])).toEqual({
          statuses: ["converted", "converted", "converted", "converted", "converted", "converted"],
          orders: 6,
        })
        expect(await reservedOf([first, second, third])).toEqual([4, 4, 4])
      })

      it("refuses a bag that needs more than is left, all or nothing, with insufficient_inventory", async () => {
        const basket = await oneOfAKind("batch", 2)
        const stole = await oneOfAKind("whole")
        const cartId = await bag({ lines: [{ piece: basket, quantity: 2 }, { piece: stole }] })
        const other = await bag({ lines: [{ piece: basket }] })
        await started(other)

        // One of the two baskets is held elsewhere: the bag of two cannot be
        // held, and the stole beside it is not held either.
        const refused = await start(cartId)
        expect(refused.status).toBe(400)
        expect(refused.data).toMatchObject({ code: "temporarily_reserved" })
        expect(await checkout.listPaymentAttempts({ cart_id: cartId })).toEqual([])

        advance(PAYMENT_HOLD_MINUTES + 1)
        const sold = await bag({ lines: [{ piece: basket, quantity: 2 }] })
        expect((await placed(sold)).status).toBe("converted")

        // Both baskets sold: stock itself is short, not merely held.
        const short = await start(cartId)
        expect(short.status).toBe(400)
        expect(short.data).toMatchObject({ code: "insufficient_inventory" })
      })

      it("gives a changed bag a fresh attempt and supersedes the old one, whose hold stops counting", async () => {
        const stole = await oneOfAKind("changed")
        const basket = await oneOfAKind("changed-basket", 3)
        const cartId = await bag({ lines: [{ piece: stole }] })
        const first = await started(cartId)

        await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: basket.variant_id, quantity: 1 },
          as(cartId)
        )
        const second = await started(cartId)
        expect(second.attempt_id).not.toBe(first.attempt_id)
        expect(await row(first.attempt_id)).toMatchObject({
          status: "expired",
          end_reason: "superseded",
        })
        expect((await row(second.attempt_id)).hold_lines).toEqual({
          lines: expect.arrayContaining([
            { inventory_item_id: stole.inventory_item_id, quantity: 1 },
            { inventory_item_id: basket.inventory_item_id, quantity: 1 },
          ]),
        })
        expect(readCartMeta((await cartOf(cartId)).metadata)?.attempt_id).toBe(second.attempt_id)

        // A changed delivery address gets a fresh attempt too, with a fresh
        // serviceability check.
        const { data: moved } = await api.get(
          `/store/carts/${cartId}?fields=shipping_address.phone`,
          as(cartId)
        )
        await api.post(
          `/store/carts/${cartId}`,
          {
            shipping_address: address({
              city: "New Delhi",
              province: "in-dl",
              postal_code: DELHI,
              phone: moved.cart.shipping_address.phone,
            }),
          },
          as(cartId)
        )
        const third = await started(cartId)
        expect(third.attempt_id).not.toBe(second.attempt_id)
        expect(await row(second.attempt_id)).toMatchObject({
          status: "expired",
          end_reason: "superseded",
        })
      })

      // The allowance counts the account, which signing in proves, never an email or a phone a
      // shopper types on a cart, which may be anyone's (ADR 0137).
      it("refuses a second cart of the same account while the first attempt is live, with 429 rate_limited, and counts no email or phone typed on a cart", async () => {
        const stole = await oneOfAKind("abuse")
        const basket = await oneOfAKind("abuse-basket", 3)
        const who = shopper()
        const mine = await bag({ lines: [{ piece: stole }], ...who })
        await started(mine)

        const sameEmail = await bag({ lines: [{ piece: basket }], email: who.email })
        const refusedEmail = await start(sameEmail)
        expect(refusedEmail.status).toBe(429)
        expect(refusedEmail.data).toMatchObject({
          code: "rate_limited",
          message: customerMessage("rate_limited", { reason: "payment_open" }),
        })
        expect(refusedEmail.headers["retry-after"]).toBeDefined()

        // Another account, with the first one's phone on its address and its email on its cart.
        const samePhone = await bag({ lines: [{ piece: basket }], phone: who.phone })
        await api.post(`/store/carts/${samePhone}`, { email: who.email }, as(samePhone))
        expect((await start(samePhone)).status).toBe(200)

        // The same cart starting again is not abuse, and neither is another
        // shopper.
        expect((await start(mine)).status).toBe(200)
        expect((await start(await bag({ lines: [{ piece: basket }] }))).status).toBe(200)
      })

      it("lets one shopper's holds go unpaid three times an hour, then refuses the next with 429 rate_limited until the first is an hour old", async () => {
        const stole = await oneOfAKind("allowance")
        const basket = await oneOfAKind("allowance-basket", 3)
        const who = shopper()
        const cartId = await bag({ lines: [{ piece: stole }], ...who })

        // A hold that lapses unpaid, Try paying again, and a bag changed
        // while paying: three holds, each of them taken.
        await started(cartId)
        advance(PAYMENT_HOLD_MINUTES + 1)
        await started(cartId)
        advance(2)
        await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: basket.variant_id, quantity: 1 },
          as(cartId)
        )
        await started(cartId)
        advance(PAYMENT_HOLD_MINUTES + 1)

        // The fourth is refused, on this cart or another with the same email
        // or phone, and holds nothing; the first hold started 24 minutes ago.
        const refused = await start(cartId)
        expect(refused.status).toBe(429)
        expect(refused.data).toMatchObject({
          code: "rate_limited",
          message: customerMessage("rate_limited", { reason: "holds_an_hour" }),
        })
        expect(refused.headers["retry-after"]).toBe(String(36 * 60))
        expect(await availability([stole.variant_id])).toEqual([
          { variant_id: stole.variant_id, state: "in_stock", available_quantity: 1 },
        ])
        const sameEmail = await bag({ lines: [{ piece: basket }], email: who.email })
        expect((await start(sameEmail)).status).toBe(429)
        // Another account with the same phone is another shopper (ADR 0137).
        const samePhone = await bag({ lines: [{ piece: basket }], phone: who.phone })
        expect((await start(samePhone)).status).toBe(200)
        expect((await start(await bag({ lines: [{ piece: basket }] }))).status).toBe(200)

        // An hour after the first hold started, the cart holds again.
        advance(36)
        expect((await start(cartId)).status).toBe(200)
      })

      it("never counts a paid attempt against the shopper's unpaid holds", async () => {
        const stole = await oneOfAKind("allowance-paid")
        const shawl = await oneOfAKind("allowance-paid-cod")
        const who = shopper()
        const cartId = await bag({ lines: [{ piece: stole }], ...who })
        await started(cartId)
        advance(PAYMENT_HOLD_MINUTES + 1)
        await started(cartId)
        advance(PAYMENT_HOLD_MINUTES + 1)

        // An order placed from another bag with the same contact was paid
        // for, so the cart's third unpaid hold still goes through.
        const order = await placed(await bag({ lines: [{ piece: shawl }], ...who }))
        expect(order.status).toBe("converted")
        expect((await start(cartId)).status).toBe(200)
      })

      it("refuses every start while ordering is paused, and the bag still works", async () => {
        const stole = await oneOfAKind("paused")
        const basket = await oneOfAKind("paused-basket", 3)
        const cartId = await bag({ lines: [{ piece: stole }] })
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: stores } = await query.graph({ entity: "store", fields: ["id", "metadata"] })
        const store = stores[0]!
        const pause = (ordering_paused: boolean) =>
          updateStoresWorkflow(container).run({
            input: {
              selector: { id: store.id },
              update: { metadata: { ...store.metadata, ordering_paused } },
            },
          })

        await pause(true)
        try {
          const refused = await start(cartId, "razorpay")
          expect(refused.status).toBe(409)
          expect(refused.data).toMatchObject({
            code: "ordering_paused",
            message: customerMessage("ordering_paused"),
          })
          expect(await checkout.listPaymentAttempts({ cart_id: cartId })).toEqual([])

          const added = await api.post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: basket.variant_id, quantity: 1 },
            { ...as(cartId), validateStatus: () => true }
          )
          expect(added.status).toBe(200)
        } finally {
          await pause(false)
        }
        expect((await start(cartId, "razorpay")).status).toBe(200)
      })

      it("continues a prepaid start without a promise while the courier is down, and refuses cash on delivery", async () => {
        const stole = await oneOfAKind("outage")
        const prepaid = await bag({ lines: [{ piece: stole }], pin: OUTAGE })
        const attempt = await started(prepaid, "razorpay")
        expect(readCartMeta((await cartOf(prepaid)).metadata)).toEqual({
          v: 1,
          attempt_id: attempt.attempt_id,
          promise: null,
        })

        const basket = await oneOfAKind("outage-basket", 3)
        const cod = await bag({ lines: [{ piece: basket }], pin: OUTAGE })
        const refused = await start(cod, "cod")
        expect(refused.status).toBe(422)
        expect(refused.data).toMatchObject({ code: "serviceability_unavailable" })
        expect(await checkout.listPaymentAttempts({ cart_id: cod })).toEqual([])

        const unserved = await bag({ lines: [{ piece: basket }], pin: TURA, province: "in-ml" })
        const refusedPin = await start(unserved, "razorpay")
        expect(refusedPin.status).toBe(422)
        expect(refusedPin.data).toMatchObject({ code: "unserviceable_pincode" })
      })

      it("needs a complete bag: contact, address and delivery, before payment can start", async () => {
        const stole = await oneOfAKind("incomplete")
        const noDelivery = await bag({ lines: [{ piece: stole }], withoutDelivery: true })
        const refused = await start(noDelivery)
        expect(refused.status).toBe(400)
        expect(refused.data.message).toMatch(/needs Standard delivery/)

        // A bag with a piece and the account's email alone: the phone lives
        // on the address, which the checkout writes whole (ADR 0099).
        const { data: created } = await api.post(
          "/store/carts",
          { region_id: regionId },
          { headers }
        )
        await moveBag(created.cart.id, shopper().email)
        await api.post(
          `/store/carts/${created.cart.id}/line-items`,
          { variant_id: stole.variant_id, quantity: 1 },
          as(created.cart.id)
        )
        const bare = await start(created.cart.id)
        expect(bare.status).toBe(400)
        expect(bare.data.message).toBe("This bag needs a complete delivery address.")
        expect(
          await checkout.listPaymentAttempts({ cart_id: [noDelivery, created.cart.id] })
        ).toEqual([])
      })

      it("leaves no hold behind when the payment session cannot be created", async () => {
        const stole = await oneOfAKind("no-session")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const before = readCartMeta((await cartOf(cartId)).metadata)
        const enable = (payment_providers: string[]) =>
          updateRegionsWorkflow(container).run({
            input: { selector: { id: regionId }, update: { payment_providers } },
          })

        // The provider is gone from the region, so the session cannot be
        // created after the hold was taken: the start fails and compensates.
        await enable([])
        try {
          const refused = await start(cartId)
          expect(refused.status).toBeGreaterThanOrEqual(400)
        } finally {
          await enable([...PROVIDERS])
        }
        expect(await checkout.listPaymentAttempts({ cart_id: cartId })).toEqual([])
        expect(readCartMeta((await cartOf(cartId)).metadata)).toEqual(before)
        expect(await availability([stole.variant_id])).toEqual([
          { variant_id: stole.variant_id, state: "in_stock", available_quantity: 1 },
        ])

        // The same bag starts once the provider is back.
        expect((await start(cartId)).status).toBe(200)
      })

      it("grants nothing to a bare id: the attempt routes answer 404 without the caller's cart, or with another's", async () => {
        const stole = await oneOfAKind("auth")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const other = await bag({ lines: [{ piece: stole }] })

        const bare = await api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider: "razorpay" },
          { headers, validateStatus: () => true }
        )
        expect(bare.status).toBe(404)
        const foreign = await start(cartId, "cod", {}, as(other))
        expect(foreign.status).toBe(404)
        expect(await checkout.listPaymentAttempts({ cart_id: cartId })).toEqual([])

        const attempt = await started(cartId)
        expect((await read(attempt.attempt_id, other)).status).toBe(404)
        expect(
          (
            await api.get(`/store/payment-attempts/${attempt.attempt_id}`, {
              headers,
              validateStatus: () => true,
            })
          ).status
        ).toBe(404)
        expect((await read("pa_missing", cartId)).status).toBe(404)
        expect((await read(attempt.attempt_id, cartId)).status).toBe(200)
        expect((await confirm(attempt.attempt_id, as(other))).status).toBe(404)
        expect((await confirm(attempt.attempt_id, { headers })).status).toBe(404)
        expect((await confirm("pa_missing", as(cartId))).status).toBe(404)
        expect((await confirm(attempt.attempt_id, as(cartId))).status).toBe(200)
      })

      it("counts starts per cart against the payment-start rate limit", async () => {
        const stole = await oneOfAKind("limit")
        const cartId = await bag({ lines: [{ piece: stole }] })
        for (let hit = 1; hit <= 10; hit += 1) expect((await start(cartId)).status).toBe(200)
        const refused = await start(cartId)
        expect(refused.status).toBe(429)
        expect(refused.data).toMatchObject({ code: "rate_limited" })
      })

      it("refuses Medusa's own completion without a live attempt, and with a bag that changed under its attempt", async () => {
        const stole = await oneOfAKind("hook")
        const bare = await bag({ lines: [{ piece: stole }] })
        const { result: collection } = await createPaymentCollectionForCartWorkflow(container).run({
          input: { cart_id: bare },
        })
        await createPaymentSessionsWorkflow(container).run({
          input: { payment_collection_id: collection.id, provider_id: PAYMENT_PROVIDER_IDS.cod },
        })
        const noAttempt = await api.post(
          `/store/carts/${bare}/complete`,
          {},
          { ...as(bare), validateStatus: () => true }
        )
        expect(noAttempt.status).toBe(409)
        expect(noAttempt.data).toMatchObject({
          code: "attempt_expired",
          message: customerMessage("attempt_expired"),
        })
        expect(await orderOf(bare)).toBeUndefined()

        // An attempt the shopper paid, then the delivery state changes in
        // another tab: the total keeps the session, and the hook finds the
        // contents changed.
        const changed = await bag({ lines: [{ piece: stole }] })
        await paid(await started(changed))
        const { data: before } = await api.get(
          `/store/carts/${changed}?fields=total,shipping_address.phone`,
          as(changed)
        )
        const phone: string = before.cart.shipping_address.phone
        await api.post(
          `/store/carts/${changed}`,
          { shipping_address: address({ postal_code: KOLKATA_NEXT_DOOR, phone }) },
          as(changed)
        )
        // The same state and delivery fee: the total, and so the payment
        // session, stay; only the hash moved.
        expect(Number((await cartOf(changed)).total)).toBe(Number(before.cart.total))
        const refused = await api.post(
          `/store/carts/${changed}/complete`,
          {},
          { ...as(changed), validateStatus: () => true }
        )
        expect(refused.status).toBe(409)
        expect(refused.data).toMatchObject({ code: "attempt_superseded" })
        expect(await orderOf(changed)).toBeUndefined()

        // Put back, the same attempt completes: the hold was never lost.
        await api.post(
          `/store/carts/${changed}`,
          { shipping_address: address({ phone }) },
          as(changed)
        )
        const completed = await api.post(
          `/store/carts/${changed}/complete`,
          {},
          { ...as(changed), validateStatus: () => true }
        )
        expect(completed.status).toBe(200)
        expect(completed.data.type).toBe("order")
      })

      // The store's own case: Medusa copies a cart's metadata, and a line's, onto the order, where the
      // payment attempt's id and its promise ride, so its store routes take none (ADR 0137).
      it("refuses metadata on Medusa's own cart and line writes, since the order copies the cart's", async () => {
        const stole = await oneOfAKind("metadata")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await started(cartId)
        const before = (await cartOf(cartId)).metadata
        const { data: read } = await api.get(`/store/carts/${cartId}?fields=items.id`, as(cartId))
        const line: string = read.cart.items[0].id
        const forged = {
          v: 1,
          attempt_id: attempt.attempt_id,
          promise: null,
          cod_confirmed_at: current.toISOString(),
        }
        const answered = { ...as(cartId), validateStatus: () => true }

        const refused = await Promise.all([
          api.post("/store/carts", { region_id: regionId, metadata: forged }, answered),
          api.post(`/store/carts/${cartId}`, { metadata: forged }, answered),
          api.post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: stole.variant_id, quantity: 1, metadata: { note: "gift" } },
            answered
          ),
          api.post(
            `/store/carts/${cartId}/line-items/${line}`,
            { quantity: 1, metadata: { note: "gift" } },
            answered
          ),
        ])

        expect(refused.map(({ status }) => status)).toEqual([400, 400, 400, 400])
        expect((await cartOf(cartId)).metadata).toEqual(before)
      })

      // The store's own case: each piece of a new cart's body takes metadata of its own at Medusa.
      it("refuses metadata on a piece of a new cart too, wherever it stands among them", async () => {
        const stole = await oneOfAKind("items-metadata")
        const piece = { variant_id: stole.variant_id, quantity: 1 }
        const noted = { ...piece, metadata: { note: "gift" } }
        const open = (items: object[]) =>
          api.post(
            "/store/carts",
            { region_id: regionId, items },
            { headers, validateStatus: () => true }
          )

        expect((await open([noted])).status).toBe(400)
        expect((await open([piece, noted])).status).toBe(400)
        expect((await open([piece])).status).toBe(200)
      })

      it("settles a paid attempt into its order, idempotently, with the attempt id and the promise on the order", async () => {
        const stole = await oneOfAKind("settle")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await heldForCod(cartId)
        const promise = readCartMeta((await cartOf(cartId)).metadata)?.promise

        const settled = await settle(attempt.attempt_id)
        expect(settled).toMatchObject({
          status: "converted",
          late: false,
          order_id: expect.stringMatching(/^order_/),
        })
        expect(settled.settled_at).not.toBeNull()
        const order = await orderOf(cartId)
        expect(order?.order_id).toBe(settled.order_id)
        expect(order?.order?.metadata).toEqual({ v: 1, attempt_id: attempt.attempt_id, promise })

        // A second settle returns the stored result; a third shopper's
        // read says sold out, since the order consumed the piece.
        expect(await settle(attempt.attempt_id)).toMatchObject({
          status: "converted",
          order_id: settled.order_id,
        })
        const { data } = await read(attempt.attempt_id, cartId)
        expect(PaymentAttemptResponse.parse(data)).toMatchObject({
          status: "converted",
          order: { id: order?.order_id },
        })
        expect(await availability([stole.variant_id])).toEqual([
          { variant_id: stole.variant_id, state: "sold_out", available_quantity: 0 },
        ])
      })

      it("converts an attempt whose cart the webhook already completed to that order", async () => {
        const stole = await oneOfAKind("webhook-first")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await started(cartId)
        await paid(attempt)

        const completed = await api.post(`/store/carts/${cartId}/complete`, {}, as(cartId))
        expect(completed.data.type).toBe("order")

        const settled = await settle(attempt.attempt_id)
        expect(settled).toMatchObject({ status: "converted", order_id: completed.data.order.id })
      })

      // The store's own case: Pay pressed again once Razorpay's webhook made the order answers the
      // attempt converted to that order, as the confirm route does (ADR 0137).
      it("answers Pay pressed again on a bag the webhook already ordered with its attempt, converted to that order", async () => {
        const stole = await oneOfAKind("webhook-then-pay")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await started(cartId)
        await paid(attempt)
        const completed = await api.post(`/store/carts/${cartId}/complete`, {}, as(cartId))
        expect(completed.data.type).toBe("order")

        const again = await started(cartId)
        expect(again).toEqual({
          ...attempt,
          status: "converted",
          razorpay: null,
          order: { id: completed.data.order.id },
        })
        expect(await settle(attempt.attempt_id)).toMatchObject({
          status: "converted",
          order_id: completed.data.order.id,
        })
      })

      it("completes a payment that arrives after the deadline when the piece is still free, marked late with a fresh promise", async () => {
        const stole = await oneOfAKind("late-free")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await heldForCod(cartId)

        advance(PAYMENT_HOLD_MINUTES + 5)
        const settled = await settle(attempt.attempt_id)
        expect(settled).toMatchObject({ status: "converted", late: true })
        expect(new Date(settled.expires_at).getTime()).toBe(
          current.getTime() + PAYMENT_HOLD_MINUTES * MINUTE_MS
        )
        const meta = readCartMeta((await cartOf(cartId)).metadata)
        expect(meta?.promise?.computed_at).toBe(current.toISOString())
        expect((await orderOf(cartId))?.order?.metadata).toEqual(meta)
      })

      it("gives up a late cash-on-delivery attempt whose piece another shopper now holds, leaving their hold intact", async () => {
        const stole = await oneOfAKind("late-taken")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await heldForCod(cartId)

        advance(PAYMENT_HOLD_MINUTES + 1)
        const theirs = await bag({ lines: [{ piece: stole }] })
        const competitor = await started(theirs)

        const settled = await settle(attempt.attempt_id)
        expect(settled).toMatchObject({
          status: "expired",
          end_reason: "abandoned",
          last_error: "temporarily_reserved",
        })
        expect(await orderOf(cartId)).toBeUndefined()
        expect(await row(competitor.attempt_id)).toMatchObject({ status: "active" })
      })

      it("waits a cart mutation on the cart lock while the attempt settles, and completes with the paid contents", async () => {
        const stole = await oneOfAKind("settling")
        const basket = await oneOfAKind("settling-basket", 3)
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await heldForCod(cartId)

        // Medusa's reservation step waits on the inventory key, so holding
        // it keeps the completion, and the cart lock settle holds, open.
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => {
          release = resolve
        })
        const holding = container
          .resolve(Modules.LOCKING)
          .execute([stole.inventory_item_id], () => gate)
        await sleep(100)
        const settling = settle(attempt.attempt_id)
        await sleep(500)
        const mutation = api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: basket.variant_id, quantity: 1 },
          { ...as(cartId), validateStatus: () => true }
        )
        await sleep(300)
        const releasedAt = Date.now()
        release()
        await holding

        const settled = await settling
        expect(settled).toMatchObject({ status: "converted" })
        const mutated = await mutation
        // The mutation waited on the cart lock: it was answered only after
        // the completion was let through, and refused either way (ADR-16).
        expect(Date.now()).toBeGreaterThanOrEqual(releasedAt)
        expect(mutated.config.headers).toBeDefined()
        expect([400, 409]).toContain(mutated.status)
        const order = await orderOf(cartId)
        expect(order?.order?.items?.map((item: LineRow) => item?.variant_id)).toEqual([
          stole.variant_id,
        ])
      })

      it("waits for a cart another workflow holds, then settles, without stranding its own attempt lock", async () => {
        const stole = await oneOfAKind("busy-cart")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await heldForCod(cartId)

        // A completion from the webhook, or a bag change, holds the cart
        // lock when settle arrives (Medusa's own lock: owner `*`).
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => {
          release = resolve
        })
        const holding = container.resolve(Modules.LOCKING).execute([cartId], () => gate)
        await sleep(100)
        const settling = settle(attempt.attempt_id)
        await sleep(1_500)
        release()
        await holding

        expect(await settling).toMatchObject({ status: "converted" })
      })

      it("gives a cash-on-delivery attempt up, with the reason recorded, when its completion fails for any other reason", async () => {
        const stole = await oneOfAKind("stuck")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await heldForCod(cartId)
        const { payment_session_id } = await row(attempt.attempt_id)
        await container.resolve(Modules.PAYMENT).deletePaymentSession(String(payment_session_id))

        // No money moved, so a failure before the order exists ends the
        // attempt at once and its hold stops counting (04 D.5).
        const settled = await settle(attempt.attempt_id)
        expect(settled).toMatchObject({
          status: "expired",
          end_reason: "abandoned",
          order_id: null,
        })
        expect(settled.last_error).toMatch(/Payment sessions are required/)
        expect(await orderOf(cartId)).toBeUndefined()
        expect(await availability([stole.variant_id])).toEqual([
          { variant_id: stole.variant_id, state: "in_stock", available_quantity: 1 },
        ])
        const { data } = await read(attempt.attempt_id, cartId)
        expect(PaymentAttemptResponse.parse(data)).toMatchObject({
          status: "expired",
          end_reason: "abandoned",
          order: null,
        })
      })

      it("never converts an attempt to an order that belongs to its replacement", async () => {
        const stole = await oneOfAKind("replaced")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const first = await heldForCod(cartId)
        // A settle that failed half way left the first attempt settling; the
        // shopper pressed Pay again, and the second attempt converted.
        await checkout.updatePaymentAttempts({ id: first.attempt_id, status: "settling" })
        const second = await heldForCod(cartId)
        expect(second.attempt_id).not.toBe(first.attempt_id)
        const converted = await settle(second.attempt_id)
        expect(converted).toMatchObject({ status: "converted" })

        // The reconciler reaches the first: its cart's order is not its own.
        const settled = await settle(first.attempt_id)
        expect(settled).toMatchObject({
          status: "expired",
          end_reason: "abandoned",
          last_error: "attempt_superseded",
          order_id: null,
        })
        expect((await orderOf(cartId))?.order_id).toBe(converted.order_id)
      })

      it("gives an attempt up at settle when the bag's contents are no longer what it was paid for", async () => {
        const stole = await oneOfAKind("moved")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await heldForCod(cartId)
        const { data: before } = await api.get(
          `/store/carts/${cartId}?fields=shipping_address.phone`,
          as(cartId)
        )
        await api.post(
          `/store/carts/${cartId}`,
          {
            shipping_address: address({
              postal_code: KOLKATA_NEXT_DOOR,
              phone: before.cart.shipping_address.phone,
            }),
          },
          as(cartId)
        )

        const settled = await settle(attempt.attempt_id)
        expect(settled).toMatchObject({
          status: "expired",
          end_reason: "abandoned",
          last_error: "attempt_superseded",
        })
        expect(await orderOf(cartId)).toBeUndefined()
      })

      it("never settles an expired attempt again once the settle window has passed", async () => {
        const stole = await oneOfAKind("stale")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const attempt = await started(cartId)
        await checkout.updatePaymentAttempts({
          id: attempt.attempt_id,
          status: "expired",
          end_reason: "lapsed",
        })

        // The window runs from the deadline, ten minutes after the start.
        advance(PAYMENT_HOLD_MINUTES + SETTLE_WINDOW_HOURS * 60 + 1)
        const settled = await settle(attempt.attempt_id)
        expect(settled).toMatchObject({ status: "expired", end_reason: "lapsed", order_id: null })
        expect(await orderOf(cartId)).toBeUndefined()
      })

      // Cash on delivery (04 T6.3, F.2, D.5 "COD placement"; ADR-119).

      // The courier delivered the order: the operator's Mark as delivered, or
      // the tracking webhook from M8, emits `delivery.created` for the
      // fulfilment, which says when it was delivered. Nothing was booked for
      // it here, so it has a booking of its own making.
      const delivered = async (orderId: string) => {
        const fulfillments = container.resolve(Modules.FULFILLMENT)
        const { id: fulfillmentId } = await fulfillments.createFulfillment({
          ...{ location_id: fixture.warehouse_id, provider_id: "shiprocket_shiprocket" },
          ...{ delivery_address: {}, items: [], labels: [], order: {} },
          additional_data: {
            shipment: {
              ...{ sr_order_ref: orderId, sr_order_id: "1", sr_shipment_id: "1", awb: orderId },
              tracking_url: "https://shiprocket.co/tracking/1",
              label_url: "https://shiprocket.co/label/1",
            },
          },
        })
        await fulfillments.updateFulfillment(fulfillmentId, { delivered_at: new Date() })
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.ORDER]: { order_id: orderId },
          [Modules.FULFILLMENT]: { fulfillment_id: fulfillmentId },
        })
        return fulfillmentId
      }
      // The arguments Medusa's event bus hands the subscriber.
      const deliveryEvent = (fulfillmentId: string) => ({
        event: { name: "delivery.created", data: { id: fulfillmentId } },
        container,
        pluginOptions: {},
      })
      const eventually = async (check: () => Promise<boolean>) => {
        const deadline = Date.now() + 15_000
        while (!(await check())) {
          if (Date.now() > deadline) throw new Error("the event was not handled in time")
          await sleep(200)
        }
      }

      it("places a cash-on-delivery order in one request, through the same hold, authorised and not yet captured", async () => {
        const stole = await oneOfAKind("cod")
        const cartId = await bag({ lines: [{ piece: stole }] })
        const cart = await cartOf(cartId)

        const placement = await placed(cartId)
        expect(placement).toMatchObject({
          provider: "cod",
          status: "converted",
          end_reason: null,
          late: false,
          amount_paise: toPaise(Number(cart.total)),
          order: { id: expect.stringMatching(/^order_/) },
        })
        expect(new Date(placement.expires_at).getTime()).toBe(
          current.getTime() + PAYMENT_HOLD_MINUTES * MINUTE_MS
        )

        const stored = await row(placement.attempt_id)
        expect(stored).toMatchObject({
          status: "converted",
          order_id: expect.stringMatching(/^order_/),
          hold_lines: { lines: [{ inventory_item_id: stole.inventory_item_id, quantity: 1 }] },
        })
        const order = await orderOf(cartId)
        expect(order?.order_id).toBe(stored.order_id)
        expect(order?.order_id).toBe(placement.order?.id)
        expect(readCartMeta(order?.order?.metadata)).toMatchObject({
          v: 1,
          attempt_id: placement.attempt_id,
          promise: expect.objectContaining({ computed_at: current.toISOString() }),
        })

        // The courier collects the cash: the payment waits for the delivery.
        expect(await paymentsOf(String(stored.order_id))).toEqual([
          expect.objectContaining({
            provider_id: CASH_ON_DELIVERY,
            amount: Number(cart.total),
            captured_at: null,
          }),
        ])
        expect(await availability([stole.variant_id])).toEqual([
          { variant_id: stole.variant_id, state: "sold_out", available_quantity: 0 },
        ])
        const { data } = await read(placement.attempt_id, cartId)
        expect(PaymentAttemptResponse.parse(data)).toEqual(placement)
      })

      it("answers a placement pressed twice, at once or again later, with the one order", async () => {
        const stole = await oneOfAKind("cod-twice")
        const cartId = await bag({ lines: [{ piece: stole }] })

        const [first, second] = await Promise.all([start(cartId, "cod"), start(cartId, "cod")])
        expect([first.status, second.status]).toEqual([200, 200])
        const placement = PaymentAttemptResponse.parse(first.data)
        expect(placement.status).toBe("converted")
        expect(PaymentAttemptResponse.parse(second.data)).toEqual(placement)
        expect(await placed(cartId)).toEqual(placement)
        expect(await checkout.listPaymentAttempts({ cart_id: cartId })).toHaveLength(1)
      })

      it("refuses a placement without a token Cloudflare vouches for, with 403 turnstile_failed, holding nothing", async () => {
        const stole = await oneOfAKind("cod-bot")
        const cartId = await bag({ lines: [{ piece: stole }] })

        for (const token of ["", REFUSED_TOKEN]) {
          const refused = await start(cartId, "cod", { [TURNSTILE_TOKEN_HEADER]: token })
          expect(refused.status).toBe(403)
          expect(refused.data).toMatchObject({
            code: "turnstile_failed",
            message: customerMessage("turnstile_failed"),
          })
        }
        expect(await checkout.listPaymentAttempts({ cart_id: cartId })).toEqual([])
        expect(await availability([stole.variant_id])).toEqual([
          { variant_id: stole.variant_id, state: "in_stock", available_quantity: 1 },
        ])

        // Paying online needs no bot check.
        const prepaid = await start(cartId, "razorpay", { [TURNSTILE_TOKEN_HEADER]: "" })
        expect(prepaid.status).toBe(200)
      })

      it("refuses cash on delivery with the reason of the COD rule that fails, holding nothing", async () => {
        const stole = await oneOfAKind("cod-rules", 4)
        const notOffered = await oneOfAKind("cod-rules-not-offered", 1, {
          details: { cod_eligible: false },
        })
        const ceiling = toRupees(BUSINESS.cod.max_order_paise)
        const dear = await oneOfAKind("cod-rules-dear", 1, { price: ceiling + 1 })

        const refusals: { cartId: string; reason: ErrorCode }[] = [
          { cartId: await bag({ lines: [{ piece: notOffered }] }), reason: "piece_not_eligible" },
          { cartId: await bag({ lines: [{ piece: dear }] }), reason: "order_over_limit" },
          {
            cartId: await bag({ lines: [{ piece: stole }], pin: GUWAHATI, province: "in-as" }),
            reason: "cod_unavailable_at_pincode",
          },
          // A phone that is no Indian mobile never reaches the cash rule: the address rule refuses
          // it before the cart keeps it (ADR 0099).
        ]
        for (const { cartId, reason } of refusals) {
          const refused = await start(cartId, "cod")
          expect({ status: refused.status, body: refused.data }).toMatchObject({
            status: 422,
            body: { code: reason, message: customerMessage(reason) },
          })
          expect(await checkout.listPaymentAttempts({ cart_id: cartId })).toEqual([])
        }
      })

      it("refuses a placement while another shopper holds the last piece, with temporarily_reserved", async () => {
        const stole = await oneOfAKind("cod-held")
        await started(await bag({ lines: [{ piece: stole }] }))

        const mine = await bag({ lines: [{ piece: stole }] })
        const refused = await start(mine, "cod")
        expect(refused.status).toBe(400)
        expect(refused.data).toMatchObject({ code: "temporarily_reserved" })
        expect(await checkout.listPaymentAttempts({ cart_id: mine })).toEqual([])
      })

      it("captures a cash-on-delivery payment when its order is delivered, once, and no prepaid payment", async () => {
        const stole = await oneOfAKind("cod-delivered")
        const placement = await placed(await bag({ lines: [{ piece: stole }] }))
        const orderId = String((await row(placement.attempt_id)).order_id)

        // Medusa's event bus hands the delivery to the subscriber.
        const fulfillmentId = await delivered(orderId)
        await container
          .resolve(Modules.EVENT_BUS)
          .emit({ name: "delivery.created", data: { id: fulfillmentId } })
        await eventually(async () => (await paymentsOf(orderId))[0]?.captured_at != null)

        // Another delivery of the same order captures nothing more.
        await captureCodOnDelivery(deliveryEvent(await delivered(orderId)))
        expect((await paymentsOf(orderId))[0]?.captures).toHaveLength(1)

        // A prepaid order's payment is the gateway's to capture, not the
        // courier's: one Razorpay authorised and has not captured yet.
        const basket = await oneOfAKind("prepaid-delivered", 3)
        const prepaidCart = await bag({ lines: [{ piece: basket }] })
        await paid(await started(prepaidCart), "authorized")
        const completed = await api.post(
          `/store/carts/${prepaidCart}/complete`,
          {},
          as(prepaidCart)
        )
        const prepaidOrderId: string = completed.data.order.id
        await captureCodOnDelivery(deliveryEvent(await delivered(prepaidOrderId)))
        expect(await paymentsOf(prepaidOrderId)).toEqual([
          expect.objectContaining({
            provider_id: PAYMENT_PROVIDER_IDS.razorpay,
            captured_at: null,
          }),
        ])

        // A fulfilment of no order is nobody's delivery.
        await expect(
          captureCodOnDelivery(deliveryEvent("ful_without_an_order"))
        ).resolves.toBeUndefined()
      })

      it("records the operator's UPI refund of a delivered cash-on-delivery order with its UTR alone, moving no money", async () => {
        const stole = await oneOfAKind("cod-refund")
        const placement = await placed(await bag({ lines: [{ piece: stole }] }))
        const orderId = String((await row(placement.attempt_id)).order_id)
        await captureCodOnDelivery(deliveryEvent(await delivered(orderId)))
        const [payment] = await paymentsOf(orderId)
        expect(payment?.captured_at).not.toBeNull()

        // The operator's Refund in Admin, the one way a refund is recorded
        // (04 D.8). A note that is not a UTR refuses it and leaves no trace.
        const operator = { headers: await signInOperator(container, api) }
        const refund = (note: string) =>
          api.post(
            `/admin/payments/${payment?.id}/refund`,
            { note },
            { ...operator, validateStatus: () => true }
          )
        const refused = await refund("asha@okaxis")
        expect(refused.status).toBe(400)
        expect(refused.data.message).toMatch(/UTR \(12 to 22 letters and digits\)/)
        expect(refused.data.message).not.toContain("asha@okaxis")
        expect((await paymentsOf(orderId))[0]?.refunds).toEqual([])

        expect((await refund("412345678901")).status).toBe(200)
        const [refunded] = await paymentsOf(orderId)
        expect(refunded?.data).toMatchObject({ method: "manual_upi", utr: "412345678901" })
        expect(refunded?.refunds).toEqual([expect.objectContaining({ note: "412345678901" })])
      })
    })
  },
})
