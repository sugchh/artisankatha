import { createHmac, randomUUID } from "node:crypto"

import {
  CLIENT_IP_HEADER,
  OrderViewResponse,
  PAYMENT_HOLD_MINUTES,
  PaymentAttemptResponse,
  STORE_FIELDS,
  TURNSTILE_TOKEN_HEADER,
  formatINR,
  istDate,
  toPaise,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { INotificationModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { config } from "../../src/config/env"
import { now, overrideClock } from "../../src/lib/clock"
import { orderEmailToken, verifyOrderToken } from "../../src/lib/order-link"
import { notifyOrderPlaced } from "../../src/lib/order-notifications"
import { RATE_LIMITS } from "../../src/lib/rate-limit"
import { redisClient } from "../../src/lib/redis"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { setupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
  type PieceOptions,
} from "../helpers/catalog"
import { eventsHaveRun, tryAgainNow } from "../helpers/events"
import { shipOrder } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { eventually, inbox, orderLinkTokenIn, sentBy, sentWith } from "../helpers/ses"
import { courierCacheKeysOf, standInShiprocket } from "../helpers/shiprocket"
import { PASSING_TOKEN, answerSiteverify } from "../helpers/turnstile"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"

jest.setTimeout(300_000)

// The checkout's last mile (04 T6.5, D.3, D.5, D.9; 03 §5.3, §5.4): the
// confirm route the browser's handler and the return handler call, the
// order view the confirmation page reads through the order cookie's token,
// with its timeline's steps and, for cash on delivery, the phone
// confirmation the operator records with Create shipment (ADR-140),
// the bag's cash on delivery on the PIN route, and the two emails of
// `order.placed`, against the booted backend, the Razorpay and Shiprocket
// fakes, Redis, Mailpit and the clock. The money contract (04 F.1
// acceptance): what the storefront shows as the total, computed as the
// storefront computes it from the cart Medusa answers with STORE_FIELDS, is
// the paise the attempt holds and the amount of the Razorpay order, with and
// without a 12.5% promotion that leaves half a paise in Medusa's totals
// (ADR-13), and the order ends captured with nothing outstanding.
//
// The old file, with what pins the old store's implementation changed (ADR 0137). Razorpay and
// Shiprocket are stand-ins in the process (ADR 0118), and Checkout's fields are signed here with
// the test key's secret, as Razorpay's window signs them. A shopper's own session says whose cart
// it is (ADR 0098): no cart header, and the confirm route answers the bag's account alone. The
// attempt's Razorpay fields carry no prefill. The attempt's order is `{ id }`, with no token (ADR
// 0145): every order is an account's, so the cases that read the view through the attempt's token
// read it through one minted for the order as its emails mint it, and the expired one is a week and
// an hour old. The order's number is read from the order. The order emails come through the fake
// SES (ADR 0139): the alert goes to the tests' own ORDER_ALERT_EMAIL, and the shopper's inbox holds
// their code email too, so the cases read the confirmation's template alone. The return without a
// cookie waits for slice 60. The PIN route's case is pincodes.spec.ts's "judges a bag's cash on
// delivery by the cash offer over its total", so it isn't brought again. The store's own cases
// check Checkout's signature from the bag's own session, send the confirmation to the account's
// own email, and open the order from the link the confirmation carries.

const KOLKATA = "700029"
const MINUTE_MS = 60_000
// The booted backend's settings, as the tests' setup gives them: the operator's alert goes to an
// inbox of the tests' own (setup.js, ADR 0139).
if (config.phase !== "run" || !config.orderAlertEmail) {
  throw new Error("the HTTP tests run with the run phase's settings and an ORDER_ALERT_EMAIL")
}
const ALERT_INBOX = config.orderAlertEmail
const CONFIRMATION = "order-confirmed"
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
// Every request to Razorpay goes to this stand-in, and Shiprocket's to the next.
const razorpay = standInRazorpay()
standInShiprocket()

type Caller = { headers: Record<string, string> }

// What the tests read of an order's payments and lines through Query. A fresh clone has no
// generated Query types (check:clean), so Query answers these untyped, and the callbacks name
// the fields they read.
type PaymentRow = Readonly<{ amount: unknown; captured_at?: unknown }> | null
type CollectionRow = Readonly<{ payments?: readonly PaymentRow[] | null }> | null
/** What the HTTP client's error says of a refused request. */
type HttpError = {
  config?: { method?: string; url?: string }
  response?: { status?: number; data?: unknown }
}
type CheckoutFields = Record<
  "razorpay_order_id" | "razorpay_payment_id" | "razorpay_signature",
  string
>

medusaIntegrationTestRunner({
  moduleName: "checkout-confirm",
  testSuite: ({ api, getContainer }) => {
    describe("confirming a payment and reading the order", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let headers: Record<string, string>
      let admin: Record<string, string>
      let regionId: string
      let fixture: CatalogFixture
      let current = new Date("2026-10-06T04:30:00.000Z")
      let restoreClock: () => void
      let restoreSiteverify: () => void
      let pieces = 0

      const advance = (minutes: number) => {
        current = new Date(current.getTime() + minutes * MINUTE_MS)
      }

      /** The next SKU of the suite's series, counted in `pieces`. */
      const nextSku = () => `KANTHA-SAR-${String((pieces += 1)).padStart(3, "0")}`
      const piece = (
        suffix: string,
        price = 1499,
        overrides: Pick<Partial<PieceOptions>, "details"> = {}
      ) =>
        createPiece(container, fixture, {
          handle: `confirm-${suffix}`,
          title: `Piece ${suffix}`,
          sku: nextSku(),
          price,
          stocked: 1,
          details: { stock_nature: "one_of_a_kind", ...overrides.details },
        })

      // The delivery address as the storefront's one address action writes
      // it, whole every time (04 C.9), the landmark in the metadata.
      const address = (phone: string) => ({
        first_name: "Asha",
        last_name: "Sen",
        address_1: "12 Lake Road",
        address_2: "Southern Avenue",
        city: "Kolkata",
        province: "in-wb",
        postal_code: KOLKATA,
        country_code: "in",
        phone,
        metadata: { v: 1, landmark: "Opposite the lake" },
      })

      // Each bag's caller: the account that holds it.
      const callers = new Map<string, Caller>()
      const as = (cartId: string): Caller => callers.get(cartId) ?? { headers }

      /** A bag ready for payment, as the storefront leaves it: the account signed in, address and Standard delivery. */
      async function bag(lines: CreatedPiece[], who = shopper()): Promise<string> {
        const { data: created } = await api.post(
          "/store/carts",
          { region_id: regionId },
          { headers }
        )
        const cartId: string = created.cart.id
        const owner = { headers: { ...headers, ...(await accountHolder(api, headers, who.email)) } }
        await api.post(`/store/carts/${cartId}/customer`, {}, owner)
        callers.set(cartId, owner)
        for (const line of lines) {
          await api.post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: line.variant_id, quantity: 1 },
            owner
          )
        }
        await api.post(
          `/store/carts/${cartId}`,
          { shipping_address: address(who.phone), billing_address: address(who.phone) },
          owner
        )
        const { data: listing } = await api.get(`/store/shipping-options?cart_id=${cartId}`, owner)
        await api.post(
          `/store/carts/${cartId}/shipping-methods`,
          { option_id: listing.shipping_options[0].id },
          owner
        )
        return cartId
      }

      /** The cart as the storefront reads it, through STORE_FIELDS, and the total it shows (04 E.4.6: `formatINR(toPaise(cart.total))`). */
      const shown = async (cartId: string) => {
        const { data } = await api.get(
          `/store/carts/${cartId}?fields=${STORE_FIELDS.carts.join(",")}`,
          as(cartId)
        )
        const total = toPaise(Number(data.cart.total))
        return { cart: data.cart, total_paise: total, displayed: formatINR(total) }
      }
      const start = async (cartId: string, provider: PaymentProvider = "razorpay") =>
        api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider, total_paise: (await shown(cartId)).total_paise },
          {
            headers: {
              ...as(cartId).headers,
              [CLIENT_IP_HEADER]: clientIp(),
              [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
            },
            validateStatus: () => true,
          }
        )
      const started = async (cartId: string, provider: PaymentProvider = "razorpay") => {
        const response = await start(cartId, provider)
        expect(response.status).toBe(200)
        return PaymentAttemptResponse.parse(response.data)
      }
      const confirm = (attemptId: string, body: Record<string, string>, caller: Caller) =>
        api.post(`/store/payment-attempts/${attemptId}/confirm`, body, {
          headers: { ...caller.headers, [CLIENT_IP_HEADER]: clientIp() },
          validateStatus: () => true,
        })
      const confirmed = async (attemptId: string, body: Record<string, string>, caller: Caller) => {
        const response = await confirm(attemptId, body, caller)
        expect(response.status).toBe(200)
        return PaymentAttemptResponse.parse(response.data)
      }
      // The shopper pays the order at Razorpay's stand-in, and its window hands back Checkout's
      // three fields, signed with the key's secret.
      const payAtStandIn = (orderId: string): CheckoutFields => {
        const payment = razorpay.pay({ order_id: orderId })
        const secret = String(process.env.RAZORPAY_KEY_SECRET)
        const signature = createHmac("sha256", secret)
          .update(`${orderId}|${payment.id}`)
          .digest("hex")
        return {
          razorpay_order_id: orderId,
          razorpay_payment_id: payment.id,
          razorpay_signature: signature,
        }
      }
      /** What Razorpay was asked to charge for the attempt's order. */
      const chargedFor = (attemptId: string) =>
        razorpay.asked.find(
          ({ call, body }) => call === "POST /orders" && body.receipt === attemptId
        )?.body.amount
      // The order's view, as the account's order route answers it (ADR 0136).
      const orderView = (orderId: string, caller: Caller) =>
        api.get(`/store/customers/me/orders/${orderId}`, { ...caller, validateStatus: () => true })
      // The order's view behind an order link's token, with the storefront's key and nothing of the
      // shopper's (ADR 0145).
      const linkView = (token: string) =>
        api.get(`/store/order-links/${token}`, { headers, validateStatus: () => true })
      /** A token for the order, as an order email mints one now. */
      const linkToken = (orderId: string) => orderEmailToken(orderId, now())
      const row = async (attemptId: string) =>
        (await checkout.listPaymentAttempts({ id: attemptId }))[0]!
      const orderOf = async (orderId: string) =>
        (
          await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: [
              "id",
              "display_id",
              "total",
              "summary",
              "payment_collections.status",
              "payment_collections.payments.amount",
              "payment_collections.payments.captured_at",
            ],
            filters: { id: orderId },
          })
        ).data[0]!

      /** The amounts of the order's captured payments: one, the whole total, once it is paid. */
      const capturedPayments = (order: Awaited<ReturnType<typeof orderOf>>) =>
        (order.payment_collections ?? [])
          .flatMap((collection: CollectionRow) => collection?.payments ?? [])
          .flatMap((payment: PaymentRow) => (payment?.captured_at ? [Number(payment.amount)] : []))

      /** A paid, converted attempt: the Razorpay order paid at the stand-in, confirmed with Checkout's fields from the shopper's own session. */
      async function placed(lines: CreatedPiece[], who = shopper()) {
        const cartId = await bag(lines, who)
        const before = await shown(cartId)
        const attempt = await started(cartId)
        const { razorpay_order_id } = await row(attempt.attempt_id)
        const fields = payAtStandIn(String(razorpay_order_id))
        const answer = await confirmed(attempt.attempt_id, fields, as(cartId))
        expect(answer.status).toBe("converted")
        const stored = await row(attempt.attempt_id)
        return { cartId, who, before, attempt, answer, order_id: String(stored.order_id) }
      }

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        restoreClock = overrideClock(() => current)
        restoreSiteverify = answerSiteverify()
        await redisClient().del(...courierCacheKeysOf(KOLKATA))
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
        admin = await signInOperator(container, api)
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id
        fixture = await catalogFixture(container)
      })

      afterAll(async () => {
        restoreClock()
        restoreSiteverify()
      })

      afterEach(() => {
        advance(PAYMENT_HOLD_MINUTES + 1)
      })

      it("answers a live prepaid attempt with its Checkout options and no order yet", async () => {
        const who = shopper()
        const cartId = await bag([await piece("options")], who)

        const attempt = await started(cartId)

        const stored = await row(attempt.attempt_id)
        expect(attempt.razorpay).toEqual({
          key_id: config.phase === "run" ? config.razorpay?.keyId : undefined,
          order_id: stored.razorpay_order_id,
          amount: attempt.amount_paise,
          currency: "INR",
        })
        expect(attempt.order).toBeNull()
        // Confirm before the payment: nothing to settle yet, the attempt as it stands.
        const early = await confirmed(attempt.attempt_id, {}, as(cartId))
        expect(early).toMatchObject({ status: "active", order: null })
        expect(early.razorpay).toEqual(attempt.razorpay)
      })

      it("charges what it shows: the displayed total is the attempt's paise and the Razorpay order's amount, and the order ends captured with nothing outstanding", async () => {
        const { before, attempt, answer, order_id } = await placed([await piece("money")])

        expect(before.displayed).toBe("₹1,598")
        expect(attempt.amount_paise).toBe(before.total_paise)
        expect(chargedFor(attempt.attempt_id)).toBe(before.total_paise)

        const order = await orderOf(order_id)
        expect(answer.order).toEqual({ id: order.id })
        expect(toPaise(Number(order.total))).toBe(before.total_paise)
        expect(capturedPayments(order)).toEqual([Number(order.total)])
        expect(Number(order.summary?.pending_difference ?? NaN)).toBe(0)
        expect(Number(order.summary?.paid_total)).toBe(Number(order.total))
      })

      it("charges what it shows with a 12.5% promotion that leaves half a paise in Medusa's totals (ADR-13)", async () => {
        const discounted = await piece("promo", 1499)
        const created = await api.post(
          "/admin/promotions",
          {
            code: `MONSOON-${randomUUID().slice(0, 8)}`,
            type: "standard",
            status: "active",
            is_automatic: true,
            is_tax_inclusive: true,
            application_method: {
              type: "percentage",
              target_type: "items",
              allocation: "across",
              value: 12.5,
              target_rules: [
                { attribute: "items.product.id", operator: "in", values: [discounted.product_id] },
              ],
            },
          },
          { headers: admin, validateStatus: () => true }
        )
        expect(created.status).toBe(200)

        const { cartId, before, attempt, order_id } = await placed([discounted])

        // ₹1,499 less 12.5% is ₹1,311.625, plus ₹99 delivery: the one rounding
        // point gives ₹1,410.63, which is what was shown, held and charged.
        expect(Number(before.cart.total)).toBeCloseTo(1410.625, 3)
        expect(before.displayed).toBe("₹1,410.63")
        expect(attempt.amount_paise).toBe(141_063)
        expect(chargedFor(attempt.attempt_id)).toBe(141_063)

        const order = await orderOf(order_id)
        expect(capturedPayments(order)).toEqual([Number(order.total)])
        expect(Number(order.summary?.pending_difference ?? NaN)).toBe(0)

        // The order view's rows add up to the charged amount, the half paisa
        // falling on the discount row.
        const view = OrderViewResponse.parse((await orderView(order_id, as(cartId))).data)
        expect(view.totals).toEqual({
          subtotal_paise: 149_900,
          discount_paise: 18_737,
          delivery_paise: 9_900,
          total_paise: 141_063,
        })
        expect(
          view.totals.subtotal_paise - view.totals.discount_paise + view.totals.delivery_paise
        ).toBe(view.totals.total_paise)
      })

      it.skip("slice 60: settles from Checkout's signed fields alone, as the return handler calls it without a cookie, and refuses a signature that does not sign the attempt", async () => {
        const cartId = await bag([await piece("signed")])
        const attempt = await started(cartId)
        const fields = payAtStandIn(String(attempt.razorpay!.order_id))
        const nobody = { headers }

        // Another order's fields, a forged signature, a caller with neither.
        expect((await confirm(attempt.attempt_id, {}, nobody)).status).toBe(404)
        expect(
          (
            await confirm(
              attempt.attempt_id,
              { ...fields, razorpay_order_id: "order_other" },
              nobody
            )
          ).status
        ).toBe(404)
        expect(
          (await confirm(attempt.attempt_id, { ...fields, razorpay_signature: "deadbeef" }, nobody))
            .status
        ).toBe(404)
        // The attempt's own cart with a bad signature is bad data, not a stranger.
        const bad = await confirm(
          attempt.attempt_id,
          { ...fields, razorpay_signature: "deadbeef" },
          as(cartId)
        )
        expect(bad.status).toBe(400)
        expect(await row(attempt.attempt_id)).toMatchObject({ status: "active" })

        const answer = await confirmed(attempt.attempt_id, fields, nobody)
        expect(answer).toMatchObject({ status: "converted", razorpay: null })
        expect(answer.order).not.toBeNull()
      })

      // The store's own case: the bag's own session confirms with Checkout's fields, which must sign
      // the attempt's own Razorpay order (ADR 0137).
      it("refuses Checkout's fields from the bag's own session unless they sign the attempt's order, and settles with ones that do", async () => {
        const cartId = await bag([await piece("signed-own")])
        const attempt = await started(cartId)
        const fields = payAtStandIn(String(attempt.razorpay!.order_id))

        for (const forged of [
          { ...fields, razorpay_signature: "deadbeef" },
          { ...fields, razorpay_order_id: "order_other" },
          { ...fields, razorpay_payment_id: "pay_other" },
        ]) {
          const bad = await confirm(attempt.attempt_id, forged, as(cartId))
          expect(bad.status).toBe(400)
          expect(bad.data.message).toBe("Invalid Razorpay payment signature")
        }
        expect(await row(attempt.attempt_id)).toMatchObject({ status: "active", order_id: null })

        const answer = await confirmed(attempt.attempt_id, fields, as(cartId))
        expect(answer).toMatchObject({ status: "converted", razorpay: null })
        expect(answer.order).not.toBeNull()
        // Confirmed again, as a second confirm after an answer that never came: the same order.
        expect(await confirmed(attempt.attempt_id, {}, as(cartId))).toEqual(answer)
      })

      it("grants nothing to a bare id: another shopper's cart cannot confirm, and the status read carries the token only to the owner", async () => {
        const cartId = await bag([await piece("stranger")])
        const other = await bag([await piece("stranger-other")])
        const attempt = await started(cartId)

        expect((await confirm(attempt.attempt_id, {}, as(other))).status).toBe(404)
        expect(
          (
            await api.get(`/store/payment-attempts/${attempt.attempt_id}`, {
              ...as(other),
              validateStatus: () => true,
            })
          ).status
        ).toBe(404)
        const own = await api.get(`/store/payment-attempts/${attempt.attempt_id}`, as(cartId))
        expect(PaymentAttemptResponse.parse(own.data).razorpay).toEqual(attempt.razorpay)
      })

      // The store's own (ADR 0150): the storefront reports a confirm that fails, unless the backend refused
      // what the browser sent, which it knows by the status or by these words.
      it("refuses what a browser made up by a status or in words of its own", async () => {
        const cartId = await bag([await piece("made-up")])
        const other = await bag([await piece("made-up-other")])
        const { attempt_id, razorpay: handoff } = await started(cartId)
        const fields = payAtStandIn(String(handoff!.order_id))
        const forged = { ...fields, razorpay_signature: "a".repeat(64) }
        const said = async (id: string, body: Record<string, string>, caller: Caller) => {
          const { status, data } = await confirm(id, body, caller)
          return [status, data.message]
        }

        const nobodys = "pa_01KD000000000000000000000Z"
        expect(await said(nobodys, fields, as(cartId))).toEqual([
          ...[404, `Payment attempt with id '${nobodys}' not found`],
        ])
        const ended: Caller = { headers: { ...headers, authorization: "Bearer x.y.z" } }
        for (const caller of [as(other), ended, { headers }]) {
          expect(await said(attempt_id, fields, caller)).toEqual([
            ...[404, `Payment attempt with id '${attempt_id}' not found`],
          ])
        }
        expect(await said(attempt_id, forged, as(cartId))).toEqual([
          ...[400, "Invalid Razorpay payment signature"],
        ])
        for (let at = 0; at < 20; at += 1) await confirm(attempt_id, forged, as(cartId))
        expect((await said(attempt_id, forged, as(cartId)))[0]).toBe(429)
      })

      // The store's own cases: settle from the confirm route, for a payment that came after its
      // deadline, and for one the store can't honour, which it refunds at once (ADR 0138).
      it("takes a late payment's piece again while it is free, and makes the order, marked late with a fresh deadline", async () => {
        const cartId = await bag([await piece("late-free")])
        const attempt = await started(cartId)
        advance(PAYMENT_HOLD_MINUTES + 5)
        const fields = payAtStandIn(String(attempt.razorpay!.order_id))

        const answer = await confirmed(attempt.attempt_id, fields, as(cartId))

        expect(answer).toMatchObject({ status: "converted", late: true, razorpay: null })
        expect(answer.order).not.toBeNull()
        expect(new Date(answer.expires_at).getTime()).toBe(
          current.getTime() + PAYMENT_HOLD_MINUTES * MINUTE_MS
        )
      })

      it("refunds a payment it can't honour at once, once, and orders nothing: a bag that changed, or a piece another shopper holds after the deadline", async () => {
        const changedCart = await bag([await piece("unhonoured-changed")])
        const changed = await started(changedCart)
        const changedFields = payAtStandIn(String(changed.razorpay!.order_id))
        const extra = await piece("unhonoured-extra")
        await api.post(
          `/store/carts/${changedCart}/line-items`,
          { variant_id: extra.variant_id, quantity: 1 },
          as(changedCart)
        )

        const lateStole = await piece("unhonoured-late")
        const lateCart = await bag([lateStole])
        const late = await started(lateCart)
        advance(PAYMENT_HOLD_MINUTES + 1)
        await started(await bag([lateStole]))
        const lateFields = payAtStandIn(String(late.razorpay!.order_id))

        for (const [attempt, fields, cartId, reason] of [
          [changed, changedFields, changedCart, "attempt_superseded"],
          [late, lateFields, lateCart, "temporarily_reserved"],
        ] as const) {
          const answer = await confirmed(attempt.attempt_id, fields, as(cartId))
          expect(answer).toMatchObject({ status: "refund_pending", order: null, razorpay: null })
          expect(await row(attempt.attempt_id)).toMatchObject({
            last_error: reason,
            razorpay_payment_id: fields.razorpay_payment_id,
            refund_receipt: `late_${attempt.attempt_id}`,
            refund_id: expect.stringMatching(/^rfnd_/),
            order_id: null,
          })
          // Asked again, it answers the same, and refunds nothing more.
          expect(await confirmed(attempt.attempt_id, {}, as(cartId))).toEqual(answer)
          const refunds = `/payments/${fields.razorpay_payment_id}/refund`
          expect(razorpay.asked.filter(({ call }) => call.endsWith(refunds))).toEqual([
            {
              call: `POST ${refunds}`,
              body: {
                amount: attempt.amount_paise,
                receipt: `late_${attempt.attempt_id}`,
                speed: "optimum",
                notes: { attempt_id: attempt.attempt_id },
              },
            },
          ])
        }
      })

      // The store's own case: an attempt completes only with its own payment session. A newer start
      // on the same bag replaced its session with one of its own (ADR 0137).
      it("refunds a late payment to an attempt a newer start replaced, and orders nothing on the newer attempt's session", async () => {
        const cartId = await bag([await piece("lapsed-then-paid")])
        const first = await started(cartId)
        advance(PAYMENT_HOLD_MINUTES + 1)
        const second = await started(cartId)
        expect(await row(first.attempt_id)).toMatchObject({
          status: "expired",
          end_reason: "lapsed",
        })
        const fields = payAtStandIn(String(first.razorpay!.order_id))

        const answer = await confirmed(first.attempt_id, fields, as(cartId))

        expect(answer).toMatchObject({ status: "refund_pending", order: null })
        expect(await row(first.attempt_id)).toMatchObject({
          last_error: "attempt_superseded",
          razorpay_payment_id: fields.razorpay_payment_id,
          refund_receipt: `late_${first.attempt_id}`,
        })
        expect(await row(second.attempt_id)).toMatchObject({ status: "active", order_id: null })
        const { data: orders } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order_cart",
          fields: ["order_id"],
          filters: { cart_id: cartId },
        })
        expect(orders).toEqual([])
      })

      it("counts confirms per attempt against the confirm rate limit of 04 D.7", async () => {
        const cartId = await bag([await piece("limit")])
        const attempt = await started(cartId)
        const { limit } = RATE_LIMITS["payment_attempt_confirm:attempt"]

        for (let hit = 0; hit < limit; hit += 1) {
          expect((await confirm(attempt.attempt_id, {}, as(cartId))).status).toBe(200)
        }
        const refused = await confirm(attempt.attempt_id, {}, as(cartId))
        expect(refused.status).toBe(429)
        expect(refused.data).toMatchObject({ code: "rate_limited" })
      })

      it("reads the order through its view token: the pieces with what is included, the address with its landmark, the payment, the sums, the frozen promise and the steps it is expected on", async () => {
        const stole = await piece("view", 3200, {
          details: {
            stock_nature: "one_of_a_kind",
            whats_included: { items: [{ quantity: 1, item: "stole" }], excludes: ["blouse piece"] },
          },
        })
        const { who, attempt, order_id } = await placed([stole])

        const response = await linkView(linkToken(order_id))
        expect(response.status).toBe(200)
        const view = OrderViewResponse.parse(response.data)
        expect(view).toMatchObject({
          display_id: Number((await orderOf(order_id)).display_id),
          email: who.email,
          stage: "placed",
          payment_method: "razorpay",
          address: {
            first_name: "Asha",
            last_name: "Sen",
            address_1: "12 Lake Road",
            address_2: "Southern Avenue",
            landmark: "Opposite the lake",
            city: "Kolkata",
            province: "in-wb",
            postal_code: KOLKATA,
            phone: who.phone,
          },
          totals: {
            subtotal_paise: 320_000,
            discount_paise: 0,
            delivery_paise: 0,
            total_paise: attempt.amount_paise,
          },
        })
        expect(view.items).toEqual([
          {
            title: "Piece view",
            option: null,
            handle: "confirm-view",
            quantity: 1,
            unit_paise: 320_000,
            total_paise: 320_000,
            image: { url: expect.stringContaining("confirm-view-1.webp"), alt: expect.any(String) },
            included: ["One stole. Blouse piece not included."],
            made_to_order: false,
            returnable: true,
          },
        ])
        // The promise rode on the cart's metadata onto the order (04 D.5).
        expect(view.promise).toMatchObject({
          dispatch_by: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          computed_at: expect.any(String),
        })
        expect(new Date(view.placed_at).getTime()).toBeGreaterThan(0)
        // Paid online: no phone confirmation, and four steps (ADR-140): placed
        // on its day in India, packing current, then each step expected by
        // the frozen promise's dispatch date and window.
        expect(view.cod_confirmed_at).toBeNull()
        const { dispatch_by, window_start, window_end } = view.promise!
        expect(view.steps).toEqual([
          {
            step: "placed",
            state: "done",
            done_on: istDate(new Date(view.placed_at)),
            expected: null,
          },
          {
            step: "packed",
            state: "current",
            done_on: null,
            expected: { from: dispatch_by, to: dispatch_by },
          },
          {
            step: "shipped",
            state: "upcoming",
            done_on: null,
            expected: { from: dispatch_by, to: dispatch_by },
          },
          {
            step: "delivered",
            state: "upcoming",
            done_on: null,
            expected: { from: window_start, to: window_end },
          },
        ])
      })

      it("marks a made-to-order piece on the order view", async () => {
        const bedspread = await piece("made", 6800, {
          details: { stock_nature: "made_to_order", dispatch_days_min: 21, dispatch_days_max: 28 },
        })
        const { order_id } = await placed([bedspread])

        const view = OrderViewResponse.parse((await linkView(linkToken(order_id))).data)
        expect(view.items).toEqual([
          expect.objectContaining({ handle: "confirm-made", made_to_order: true }),
        ])
      })

      it("names the chosen option of a piece of two variants with the option's title, as the bag names it", async () => {
        const saree = await createPiece(container, fixture, {
          handle: "confirm-blouse",
          title: "Piece blouse",
          price: 1899,
          stocked: 1,
          option: {
            title: "Blouse piece",
            variants: [
              { value: "Not included", sku: nextSku() },
              { value: "Included", sku: nextSku() },
            ],
          },
        })
        const { order_id } = await placed([{ ...saree, variant_id: saree.variant_ids[1]! }])

        const view = OrderViewResponse.parse((await linkView(linkToken(order_id))).data)
        expect(view.items).toEqual([
          expect.objectContaining({ handle: "confirm-blouse", option: "Blouse piece: Included" }),
        ])
      })

      it("answers 404 for a forged token, an expired token and nothing else about the order", async () => {
        const { order_id } = await placed([await piece("tokens")])
        const token = linkToken(order_id)
        const [body] = token.split(".")

        expect((await linkView(`${body}.forgedsignature`)).status).toBe(404)
        expect((await linkView("not-a-token")).status).toBe(404)
        expect((await linkView(token)).status).toBe(200)
        advance((7 * 24 + 1) * 60)
        expect((await linkView(token)).status).toBe(404)
      })

      it("answers a cash-on-delivery placement with its order, whose view through the order's link waits on the phone confirmation until the operator records it with Create shipment", async () => {
        const basket = await piece("cod", 950, { details: { stock_nature: "one_of_a_kind" } })
        const cartId = await bag([basket])

        const answer = await started(cartId, "cod")

        expect(answer).toMatchObject({ status: "converted", provider: "cod", razorpay: null })
        const orderId = String((await row(answer.attempt_id)).order_id)
        expect(answer.order).toEqual({ id: orderId })
        const token = linkToken(orderId)
        const view = OrderViewResponse.parse((await linkView(token)).data)
        expect(view.payment_method).toBe("cod")
        expect(view.totals.total_paise).toBe(answer.amount_paise)
        // Five steps, the call between placed and packed, and current (ADR-140).
        expect(view.cod_confirmed_at).toBeNull()
        expect(view.steps.map(({ step, state }) => [step, state])).toEqual([
          ["placed", "done"],
          ["confirmed", "current"],
          ["packed", "upcoming"],
          ["shipped", "upcoming"],
          ["delivered", "upcoming"],
        ])

        // The operator ticks "Confirmed by phone" in Create shipment's dialog.
        const shipped = await shipOrder(api, admin, orderId, { cod_confirmed: true })
        expect(shipped.status).toBe(200)

        // Create shipment packed the order as well (ADR-176): packed is done on
        // the day Medusa took the fulfilment, the wall clock's, and on its way is
        // where the order stands.
        const after = OrderViewResponse.parse((await linkView(token)).data)
        expect(after.cod_confirmed_at).toBe(current.toISOString())
        expect(after.steps.slice(0, 4)).toEqual([
          view.steps[0],
          { step: "confirmed", state: "done", done_on: istDate(current), expected: null },
          { step: "packed", state: "done", done_on: expect.any(String), expected: null },
          { ...view.steps[3], state: "current" },
        ])
      })

      it("sends one order-confirmed email per order and alerts the owner once, however often the event is replayed", async () => {
        const { who, order_id } = await placed([await piece("emails")])
        const { display_id } = await orderOf(order_id)
        const notifications = container.resolve(Modules.NOTIFICATION)
        const alerts = () =>
          notifications.listNotifications({ resource_id: order_id, template: "owner-new-order" })

        // The subscriber sends both on `order.placed`, the alert to the
        // tests' own ORDER_ALERT_EMAIL; a replay sends neither again.
        await eventually(async () => (await sentWith(who.email, CONFIRMATION)).length === 1)
        await eventually(async () => (await alerts()).length === 1)
        const [alert] = await alerts()
        expect(alert).toMatchObject({ to: ALERT_INBOX, channel: "email" })
        await eventually(async () => (await sentBy(ALERT_INBOX, alert!.id)).length === 1)
        await notifyOrderPlaced(container, order_id)
        await notifyOrderPlaced(container, order_id)

        const [confirmation] = await sentWith(who.email, CONFIRMATION)
        expect(confirmation!.subject).toBe(`We've got your order AK-${display_id}`)
        const [message] = await sentBy(ALERT_INBOX, alert!.id)
        expect(message!.subject).toMatch(
          new RegExp(`^New order AK-${display_id}: ₹1,598 to Kolkata$`)
        )
        await sleep(1_000)
        expect(await sentWith(who.email, CONFIRMATION)).toHaveLength(1)
        expect(await alerts()).toHaveLength(1)
        expect(await sentBy(ALERT_INBOX, alert!.id)).toHaveLength(1)
      })

      // The store's own case (ADR 0164): the two emails go apart, and the bus tries the event again
      // for the one that failed. SES refuses the account's address until the shopper corrects it.
      it("tries a confirmation that failed again until it goes, tells Sentry on the last try alone, and sends the alert that went no second time", async () => {
        const who = shopper()
        const cartId = await bag([await piece("tried-again")], who)
        const customers = container.resolve(Modules.CUSTOMER)
        const [account] = await customers.listCustomers({ email: who.email, has_account: true })
        await customers.updateCustomers(account!.id, { email: `unverified-${who.email}` })
        const sentry = recordSentry()
        const today = current
        try {
          const attempt = await started(cartId)
          const { razorpay_order_id } = await row(attempt.attempt_id)
          const fields = payAtStandIn(String(razorpay_order_id))
          await confirmed(attempt.attempt_id, fields, as(cartId))
          const order_id = String((await row(attempt.attempt_id)).order_id)
          const emails = async () =>
            Object.fromEntries(
              (
                await container
                  .resolve(Modules.NOTIFICATION)
                  .listNotifications({ resource_id: order_id })
              ).map(({ template, status, id }) => [template, { status, id }])
            )

          await eventsHaveRun()
          const { [CONFIRMATION]: confirmation, "owner-new-order": alert } = await emails()
          expect([confirmation?.status, alert?.status]).toEqual(["failure", "success"])
          expect(await sentry.reported(order_id, "order")).toEqual([])

          // The store's clock moves to the last try's time, after the 127 minutes of the waits.
          current = new Date(Date.now() + 127 * MINUTE_MS)
          await tryAgainNow(container, "order.placed", { id: order_id })
          await eventsHaveRun()
          expect(await sentry.reported(order_id, "order")).toEqual([
            {
              label: "email_not_sent",
              value: expect.stringContaining("code=MessageRejected template=order-confirmed"),
            },
          ])

          await customers.updateCustomers(account!.id, { email: who.email })
          await tryAgainNow(container, "order.placed", { id: order_id })
          await eventsHaveRun()
          expect(await sentWith(who.email, CONFIRMATION)).toHaveLength(1)
          expect(await emails()).toEqual({
            [CONFIRMATION]: { status: "success", id: confirmation!.id },
            "owner-new-order": alert,
          })
          expect(await sentBy(ALERT_INBOX, alert!.id)).toHaveLength(1)
        } finally {
          current = today
          await sentry.close()
        }
      })

      it("sends nothing for an order placed with notifications off", async () => {
        const { who, order_id } = await placed([await piece("quiet")])
        const notifications = container.resolve<
          INotificationModuleService & { softDeleteNotifications(ids: string[]): Promise<unknown> }
        >(Modules.NOTIFICATION)
        const sent = () => notifications.listNotifications({ resource_id: order_id })
        await eventually(async () => (await sent()).length === 2)
        await container.resolve(Modules.ORDER).updateOrders(order_id, { no_notification: true })
        // The subscriber has spent both keys; freed, as the send helper frees
        // a failed one, a replay would send both again but for the switch.
        await notifications.softDeleteNotifications((await sent()).map(({ id }) => id))

        await notifyOrderPlaced(container, order_id)

        await sleep(1_000)
        expect(await sent()).toEqual([])
        expect(await sentWith(who.email, CONFIRMATION)).toHaveLength(1)
      })

      // The store's own case (ADR 0139): the confirmation goes to the account that placed the
      // order, never to the email the cart was given, which a signed-in shopper can set to anyone's,
      // and its pill opens the order's link (ADR 0145). The alert names the account's email.
      it("sends the confirmation to the account's own email, with the order's link, whatever email the cart was given", async () => {
        const who = shopper()
        const stranger = shopper().email
        const cartId = await bag([await piece("whose-email")], who)
        await api.post(`/store/carts/${cartId}`, { email: stranger }, as(cartId))
        const attempt = await started(cartId)
        const { razorpay_order_id } = await row(attempt.attempt_id)
        const fields = payAtStandIn(String(razorpay_order_id))
        expect((await confirmed(attempt.attempt_id, fields, as(cartId))).status).toBe("converted")
        const order_id = String((await row(attempt.attempt_id)).order_id)

        await eventually(async () => (await sentWith(who.email, CONFIRMATION)).length === 1)
        const [confirmation] = await sentWith(who.email, CONFIRMATION)
        expect(verifyOrderToken(orderLinkTokenIn(confirmation!.text), now())).toEqual({
          order_id,
          scope: "view",
        })
        // The two emails go at once, so the confirmation's arrival says nothing of the alert's row.
        const alerts = () =>
          container
            .resolve(Modules.NOTIFICATION)
            .listNotifications({ resource_id: order_id, template: "owner-new-order" })
        await eventually(async () => (await alerts()).length === 1)
        const [alertRow] = await alerts()
        await eventually(async () => (await sentBy(ALERT_INBOX, alertRow!.id)).length === 1)
        const [alert] = await sentBy(ALERT_INBOX, alertRow!.id)
        expect(alert!.text).toContain(who.email)
        expect(alert!.text).not.toContain(stranger)
        expect(alert!.text).toContain(`/app/orders/${order_id}`)
        expect(await inbox(stranger)).toEqual([])
      })

      // The store's own case (ADR 0145): the link the confirmation carries is
      // <STOREFRONT_URL>/order/<token>, and its token opens the same order's view as the account's
      // page reads it, with nothing of the shopper's but the link, and no cache may keep it.
      it("opens the order from the link the confirmation email carries, without signing in", async () => {
        const { who, cartId, order_id } = await placed([await piece("emailed-link")])

        await eventually(async () => (await sentWith(who.email, CONFIRMATION)).length === 1)
        const [confirmation] = await sentWith(who.email, CONFIRMATION)
        expect(confirmation!.text).toContain("The link works for 7 days.")

        const response = await linkView(orderLinkTokenIn(confirmation!.text))
        expect(response.status).toBe(200)
        expect(response.headers["cache-control"]).toBe("private, no-store")
        const view = OrderViewResponse.parse(response.data)
        expect(view.display_id).toBe(Number((await orderOf(order_id)).display_id))
        expect(view).toEqual(OrderViewResponse.parse((await orderView(order_id, as(cartId))).data))
      })
    })
  },
})
