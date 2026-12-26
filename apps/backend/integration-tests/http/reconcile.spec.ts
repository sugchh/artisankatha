import {
  CLIENT_IP_HEADER,
  PAYMENT_HOLD_MINUTES,
  PaymentAttemptResponse,
  formatINR,
  paise,
  toPaise,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { watchForSilence } from "../../src/lib/jobs"
import {
  RECONCILER_LOCK_KEY,
  reconcilePaymentAttempts,
  runReconciler,
} from "../../src/lib/reconcile-attempts"
import { redisClient } from "../../src/lib/redis"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { runRefundAttempt } from "../../src/scripts/refund-attempt"
import { setupStore } from "../../src/scripts/setup-store"
import { startPaymentAttemptWorkflow } from "../../src/workflows/checkout/start-payment-attempt"
import { checkoutAddress } from "../helpers/address"
import { catalogFixture, createPiece, type CatalogFixture } from "../helpers/catalog"
import { standInRazorpay } from "../helpers/razorpay"
import { holdReconciler } from "../helpers/reconciler"
import { recordSentry } from "../helpers/sentry"
import { eventually, sentWith } from "../helpers/ses"
import { courierCacheKeysOf, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"

jest.setTimeout(300_000)

// The payment reconciler and the refunds of payments that cannot become
// orders (04 T6.6, D.4, D.5; 03 §3.7, §5.3; ADR-16, ADR-17): the booted
// backend with Medusa's own cart routes, the Razorpay fake behind
// RAZORPAY_API_BASE_URL, where a test pays, takes Razorpay down for an
// order's payments or has it refuse refunds, the Shiprocket fake, Mailpit
// for the emails and a recording Sentry client. The clock runs on the wall
// clock plus an offset a test moves forward, because an attempt's age is
// counted from the row's own `created_at`. The suite holds the reconciler's
// lock throughout, so the scheduled run leaves it to the tests, which call
// the run directly; each test holds pieces of its own.
//
// The old file, with what pins the old store's implementation changed (ADR 0138). Razorpay and
// Shiprocket are stand-ins in the process (ADR 0118), reset before each test, and the clock is the
// checkout module's. A shopper's own session says whose cart it is (ADR 0098): every bag is an
// account's, and every call about it carries the account's token. The start's body carries the
// total the page shows. The refund email comes through the fake SES (ADR 0127), beside the
// account's own code email, so the suite reads the refund's template alone. A failure's log line is
// read beside Sentry's report of it (ADR 0150). The order email is read the same way as the
// refund's, by its template (ADR 0139).
// The HTTP tests never run the job on its schedule (setup.js), so the suite holds the job's lock
// only in the case about the lock.

const KOLKATA = "700029"
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const REFUND_TEMPLATE = "payment-refunded-unavailable"
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Every request to Razorpay goes to this stand-in, and Shiprocket's to the next.
const razorpay = standInRazorpay()
standInShiprocket()

type Caller = { headers: Record<string, string> }

medusaIntegrationTestRunner({
  moduleName: "reconcile",
  testSuite: ({ api, getContainer }) => {
    describe("reconciling payment attempts and refunding what cannot be honoured", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let headers: Record<string, string>
      let regionId: string
      let fixture: CatalogFixture
      let pieces = 0
      let offset = 0
      let restoreClock: () => void = () => {}
      let errors: jest.SpyInstance
      let sentry: ReturnType<typeof recordSentry>

      const advance = (ms: number) => {
        offset += ms
      }

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        sentry = recordSentry()
        await redisClient().del(...courierCacheKeysOf(KOLKATA))
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id
        fixture = await catalogFixture(container)
      })

      // Every test starts on the wall clock, so an attempt it makes is new, and with a Razorpay
      // that holds none of another test's payments.
      beforeEach(() => {
        offset = 0
        razorpay.reset()
      })

      afterAll(async () => {
        restoreClock()
        errors.mockRestore()
        await sentry.close()
      })

      const oneOfAKind = (suffix: string, price = 1499) =>
        createPiece(container, fixture, {
          handle: `reconcile-${suffix}`,
          title: `Piece ${suffix}`,
          sku: `KANTHA-SAR-${String((pieces += 1)).padStart(3, "0")}`,
          price,
          stocked: 1,
          details: { stock_nature: "one_of_a_kind" },
        })

      // Each bag's caller: the account that holds it.
      const callers = new Map<string, Caller>()
      const as = (cartId: string): Caller => callers.get(cartId) ?? { headers }

      // A bag ready for payment through Medusa's own routes, as the
      // storefront leaves it: the piece, contact, the address and delivery.
      async function bag(variantId: string) {
        const who = shopper()
        const { data: created } = await api.post(
          "/store/carts",
          { region_id: regionId },
          { headers }
        )
        const cartId: string = created.cart.id
        const owner = { headers: { ...headers, ...(await accountHolder(api, headers, who.email)) } }
        await api.post(`/store/carts/${cartId}/customer`, {}, owner)
        callers.set(cartId, owner)
        await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: variantId, quantity: 1 },
          owner
        )
        const address = checkoutAddress({ postal_code: KOLKATA, phone: who.phone })
        await api.post(
          `/store/carts/${cartId}`,
          { shipping_address: address, billing_address: address },
          owner
        )
        const { data: listing } = await api.get(`/store/shipping-options?cart_id=${cartId}`, owner)
        await api.post(
          `/store/carts/${cartId}/shipping-methods`,
          { option_id: listing.shipping_options[0].id },
          owner
        )
        return { cartId, email: who.email }
      }

      const start = async (cartId: string) => {
        const { data: shown } = await api.get(`/store/carts/${cartId}?fields=total`, as(cartId))
        return api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider: "razorpay", total_paise: toPaise(Number(shown.cart.total)) },
          {
            headers: { ...as(cartId).headers, [CLIENT_IP_HEADER]: clientIp() },
            validateStatus: () => true,
          }
        )
      }
      const row = async (attemptId: string) =>
        (await checkout.listPaymentAttempts({ id: attemptId }))[0]!

      // A bag with a held piece and its Razorpay order.
      async function pressedPay(suffix: string) {
        const piece = await oneOfAKind(suffix)
        const { cartId, email } = await bag(piece.variant_id)
        const response = await start(cartId)
        expect(response.status).toBe(200)
        const attempt = await row(PaymentAttemptResponse.parse(response.data).attempt_id)
        return { piece, cartId, email, attempt, orderId: String(attempt.razorpay_order_id) }
      }

      // The bag changes in another tab while the shopper pays.
      async function changeBag(cartId: string, suffix: string) {
        const other = await oneOfAKind(suffix)
        await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: other.variant_id, quantity: 1 },
          as(cartId)
        )
      }

      // The shopper pays the Razorpay order at the stand-in, or tries and fails.
      const pay = (orderId: string, status: "captured" | "failed" = "captured") => ({
        payments: [razorpay.pay({ order_id: orderId, status })],
      })
      const ordersOf = async (cartId: string) =>
        (
          await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order_cart",
            fields: ["order_id", "order.display_id", "order.metadata"],
            filters: { cart_id: cartId },
          })
        ).data.filter((link: { order_id?: string | null }) => link.order_id)
      const visited = async (attemptId: string) =>
        (await reconcilePaymentAttempts(container)).filter(
          (visit) => visit.attempt_id === attemptId
        )
      const availability = async (variantId: string) =>
        (await api.get(`/store/availability?variant_id=${variantId}`, { headers })).data.variants[0]
      // The refund emails the fake SES took for an address: the account's code email and the order
      // confirmations are there too.
      const refundEmails = (email: string) => sentWith(email, REFUND_TEMPLATE)
      // The failure lines the backend logged about an attempt.
      const logged = (attemptId: string) =>
        errors.mock.calls
          .map(([line]) => String(line))
          .filter((line) => line.includes(`attempt_id=${attemptId}`))

      it("leaves the run to the one holding its lock", async () => {
        const release = await holdReconciler(container)
        expect(await runReconciler(container)).toBeNull()
        await release()
      })

      it("completes a paid attempt nobody confirmed once it is two minutes old, and the order email goes out", async () => {
        const { cartId, email, attempt, orderId } = await pressedPay("browser-closed")
        pay(orderId)

        // The shopper's own confirm has two minutes before the reconciler steps in.
        expect(await visited(attempt.id)).toEqual([])
        expect((await row(attempt.id)).status).toBe("active")

        advance(3 * MINUTE_MS)
        expect(await visited(attempt.id)).toEqual([{ attempt_id: attempt.id, action: "settle" }])
        const settled = await row(attempt.id)
        expect(settled).toMatchObject({ status: "converted", order_id: expect.any(String) })
        expect(settled.last_reconciled_at).not.toBeNull()
        const [order] = await ordersOf(cartId)
        expect(order?.order_id).toBe(settled.order_id)
        await eventually(async () => (await sentWith(email, "order-confirmed")).length === 1)
        expect((await sentWith(email, "order-confirmed"))[0]!.subject).toBe(
          `We've got your order AK-${order?.order?.display_id}`
        )

        // A converted attempt is never visited again.
        advance(3 * MINUTE_MS)
        expect(await visited(attempt.id)).toEqual([])
      })

      it("resumes an attempt a stopped process left settling", async () => {
        const { cartId, attempt, orderId } = await pressedPay("restarted")
        pay(orderId)
        // The process stopped after settle marked the attempt and before the order existed.
        await checkout.updatePaymentAttempts({ id: attempt.id, status: "settling" })

        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "converted" })
        expect(await ordersOf(cartId)).toHaveLength(1)
      })

      it("gives up a cash-on-delivery placement that stopped before its order existed, placing no order", async () => {
        const { piece, cartId, attempt } = await pressedPay("cod-stopped")
        // A placement holds its pieces as the attempt it starts; this one's
        // process stopped before settle placed the order.
        await checkout.updatePaymentAttempts({ id: attempt.id, provider: "cod" })

        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({
          status: "expired",
          end_reason: "abandoned",
          order_id: null,
        })
        expect(await ordersOf(cartId)).toEqual([])
        expect(await availability(piece.variant_id)).toMatchObject({ state: "in_stock" })
      })

      it("refunds a payment for a bag that changed in another tab, never makes the order, and apologises once", async () => {
        const { cartId, email, attempt, orderId } = await pressedPay("changed-tab")
        const { payments } = pay(orderId)
        await changeBag(cartId, "changed-tab-extra")

        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({
          status: "refund_pending",
          refund_receipt: `late_${attempt.id}`,
          refund_status: "pending",
          last_error: "attempt_superseded",
          order_id: null,
        })
        expect(await ordersOf(cartId)).toEqual([])
        expect(razorpay.refundsOf(orderId)).toEqual([
          expect.objectContaining({
            payment_id: payments[0]!.id,
            amount: attempt.amount_paise,
            receipt: `late_${attempt.id}`,
            speed_requested: "optimum",
          }),
        ])

        await eventually(async () => (await refundEmails(email)).length === 1)
        const [apology] = await refundEmails(email)
        // The piece and the delivery fee below the free-delivery threshold.
        expect(apology!.subject).toBe(
          `We've started your ${formatINR(paise(attempt.amount_paise))} refund`
        )
        expect(apology!.text).toContain("Your bag changed while you paid")
        expect(apology!.text).toContain("Open your bag")

        // The next tier reads the refund again: processed, with the bank's ARN.
        advance(3 * MINUTE_MS)
        expect(await visited(attempt.id)).toEqual([
          { attempt_id: attempt.id, action: "refresh_refund" },
        ])
        expect(await row(attempt.id)).toMatchObject({
          status: "refunded",
          refund_status: "processed",
          utr_or_arn: expect.stringMatching(/^\d{14}$/),
        })
        await sleep(1_000)
        expect(await refundEmails(email)).toHaveLength(1)
        expect(razorpay.refundsOf(orderId)).toHaveLength(1)
      })

      it("refunds a late payment whose piece another shopper took meanwhile, with the apology for the piece", async () => {
        const { piece, email, attempt, orderId } = await pressedPay("late-taken")
        advance((PAYMENT_HOLD_MINUTES + 1) * MINUTE_MS)
        const theirs = await bag(piece.variant_id)
        expect((await start(theirs.cartId)).status).toBe(200)
        pay(orderId)

        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({
          status: "refund_pending",
          last_error: "temporarily_reserved",
        })
        await eventually(async () => (await refundEmails(email)).length === 1)
        const [apology] = await refundEmails(email)
        expect(apology!.text).toContain("We couldn't secure your piece")
        expect(apology!.text).not.toContain("Open your bag")
      })

      it("lapses an unpaid attempt at its deadline, so its hold stops counting, then visits it hourly and abandons it a day on", async () => {
        const { piece, attempt } = await pressedPay("lapsed")
        expect(await availability(piece.variant_id)).toMatchObject({
          state: "temporarily_reserved",
        })

        advance((PAYMENT_HOLD_MINUTES + 1) * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "expired", end_reason: "lapsed" })
        expect(await availability(piece.variant_id)).toMatchObject({ state: "in_stock" })

        // Every run in its first thirty minutes; past them, an hour between visits.
        advance(10 * MINUTE_MS)
        expect(await visited(attempt.id)).toHaveLength(1)
        advance(30 * MINUTE_MS)
        expect(await visited(attempt.id)).toEqual([])
        advance(31 * MINUTE_MS)
        expect(await visited(attempt.id)).toHaveLength(1)

        // A day after its deadline with no payment at all on its Razorpay order.
        advance(23 * HOUR_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "expired", end_reason: "abandoned" })
        advance(2 * HOUR_MS)
        expect(await visited(attempt.id)).toEqual([])
      })

      it("keeps an attempt with a failed payment for its whole 72 hours, then abandons it", async () => {
        const { attempt, orderId } = await pressedPay("declined")
        pay(orderId, "failed")

        advance((PAYMENT_HOLD_MINUTES + 1) * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        advance(25 * HOUR_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "expired", end_reason: "lapsed" })

        advance(48 * HOUR_MS)
        expect(await visited(attempt.id)).toEqual([{ attempt_id: attempt.id, action: "close" }])
        expect(await row(attempt.id)).toMatchObject({ status: "expired", end_reason: "abandoned" })
      })

      it("raises a settle failure in Sentry with the attempt id, and the next tier completes it once Razorpay is back", async () => {
        const { cartId, attempt, orderId } = await pressedPay("settle-failure")
        pay(orderId)
        // Razorpay goes down after settle has seen the payment, before
        // Medusa's completion authorises it.
        razorpay.outage(orderId, "down", 1)

        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        const failed = await row(attempt.id)
        expect(failed).toMatchObject({ status: "settling", order_id: null })
        expect(failed.last_error).toBe("Razorpay is unavailable (orderPayments)")
        expect(await ordersOf(cartId)).toEqual([])
        expect(await sentry.reported(attempt.id)).toEqual([
          { label: "settle_failed", value: "Razorpay is unavailable (orderPayments)" },
        ])
        expect(logged(attempt.id)).toEqual([
          `settle_failed attempt_id=${attempt.id} cause=Razorpay is unavailable (orderPayments)`,
        ])

        // Still down: the next tier finds nothing to complete and keeps the attempt.
        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "settling" })

        // The cause is fixed; the next tier completes the settle.
        razorpay.outage(orderId, "up")
        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "converted" })
        expect(await ordersOf(cartId)).toHaveLength(1)
      })

      it("raises a refused refund in Sentry, leaves it alone for the next hour, and refund-attempt re-drives it under the same receipt", async () => {
        const { cartId, email, attempt, orderId } = await pressedPay("refund-refused")
        pay(orderId)
        razorpay.refundMode(orderId, "refused")
        await changeBag(cartId, "refund-refused-extra")

        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({
          status: "refund_failed",
          refund_receipt: `late_${attempt.id}`,
          refund_id: null,
          last_error: "attempt_superseded",
        })
        // Razorpay's own words go to Sentry alone.
        expect(await sentry.reported(attempt.id)).toEqual([
          { label: "refund_failed", value: expect.stringMatching(/Razorpay refused the request/) },
        ])
        expect(logged(attempt.id)).toEqual([
          `refund_failed attempt_id=${attempt.id} cause=razorpay_refused`,
        ])
        // No refund started, so no email yet; and the reconciler's next run leaves it alone (ADR 0200).
        await sleep(1_000)
        expect(await refundEmails(email)).toEqual([])
        advance(3 * MINUTE_MS)
        expect(await visited(attempt.id)).toEqual([])

        // A live or pending attempt is not the script's.
        const other = await pressedPay("refund-refused-live")
        await expect(runRefundAttempt(container, other.attempt.id)).rejects.toThrow(
          /re-drives a refund_failed attempt/
        )

        // The operator fixes the cause and re-drives.
        razorpay.refundMode(orderId, "processed")
        const redriven = await runRefundAttempt(container, attempt.id)
        expect(redriven).toMatchObject({
          status: "refund_pending",
          refund_id: expect.stringMatching(/^rfnd_/),
        })
        expect(razorpay.refundsOf(orderId)).toEqual([
          expect.objectContaining({ receipt: `late_${attempt.id}` }),
        ])
        await eventually(async () => (await refundEmails(email)).length === 1)
        expect((await refundEmails(email))[0]!.text).toContain("Your bag changed while you paid")

        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "refunded" })
      })

      it("re-drives a refund whose call never reached Razorpay, once", async () => {
        const { attempt, orderId } = await pressedPay("refund-interrupted")
        const { payments } = pay(orderId)
        // The process stopped after writing the refund's obligation.
        await checkout.updatePaymentAttempts({
          id: attempt.id,
          status: "refund_pending",
          refund_receipt: `late_${attempt.id}`,
          razorpay_payment_id: payments[0]!.id,
          last_error: "attempt_superseded",
        })

        advance(3 * MINUTE_MS)
        expect(await visited(attempt.id)).toEqual([
          { attempt_id: attempt.id, action: "redrive_refund" },
        ])
        expect(await row(attempt.id)).toMatchObject({
          status: "refund_pending",
          refund_id: expect.stringMatching(/^rfnd_/),
        })
        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "refunded" })
        expect(razorpay.refundsOf(orderId)).toHaveLength(1)
      })

      // The store's own cases (ADR 0138): a refund Razorpay couldn't be reached for is the job's to
      // make again, a refund is never made for an attempt that became an order, and a visit whose
      // settle failed gives nothing up.
      it("keeps a refund Razorpay couldn't be reached for pending, and the next tier makes it, once", async () => {
        const { cartId, email, attempt, orderId } = await pressedPay("refund-outage")
        pay(orderId)
        await changeBag(cartId, "refund-outage-extra")
        // Razorpay goes down after settle has seen the payment, before the refund is asked for.
        razorpay.outage(orderId, "down", 1)

        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({
          status: "refund_pending",
          refund_receipt: `late_${attempt.id}`,
          refund_id: null,
          last_error: "attempt_superseded",
        })
        expect(razorpay.refundsOf(orderId)).toEqual([])
        expect(logged(attempt.id)).toEqual([])
        await sleep(1_000)
        expect(await refundEmails(email)).toEqual([])

        razorpay.outage(orderId, "up")
        advance(3 * MINUTE_MS)
        expect(await visited(attempt.id)).toEqual([
          { attempt_id: attempt.id, action: "redrive_refund" },
        ])
        expect(await row(attempt.id)).toMatchObject({
          status: "refund_pending",
          refund_id: expect.stringMatching(/^rfnd_/),
        })
        expect(razorpay.refundsOf(orderId)).toEqual([
          expect.objectContaining({ receipt: `late_${attempt.id}` }),
        ])
        await eventually(async () => (await refundEmails(email)).length === 1)
      })

      it("never refunds a payment whose attempt became an order, and reports refund_blocked", async () => {
        const { attempt, orderId } = await pressedPay("refund-blocked")
        const { payments } = pay(orderId)
        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        expect(await row(attempt.id)).toMatchObject({ status: "converted" })
        // Two processes raced: one made the order, and the other wrote a refund's obligation.
        await checkout.updatePaymentAttempts({
          id: attempt.id,
          status: "refund_pending",
          order_id: null,
          refund_receipt: `late_${attempt.id}`,
          razorpay_payment_id: payments[0]!.id,
        })

        advance(3 * MINUTE_MS)
        expect(await visited(attempt.id)).toEqual([
          { attempt_id: attempt.id, action: "redrive_refund" },
        ])
        expect(await row(attempt.id)).toMatchObject({ status: "refund_pending", refund_id: null })
        expect(razorpay.refundsOf(orderId)).toEqual([])
        const why = "the attempt's order exists"
        expect(logged(attempt.id)).toEqual([`refund_blocked attempt_id=${attempt.id} cause=${why}`])
        expect(await sentry.reported(attempt.id)).toEqual([{ label: "refund_blocked", value: why }])
      })

      it("gives up nothing on a visit whose settle failed, and writes only the visit's time", async () => {
        const { cartId, attempt } = await pressedPay("cod-settle-failed")
        await checkout.updatePaymentAttempts({ id: attempt.id, provider: "cod" })
        // Another workflow holds the bag for longer than settle waits, so settle fails.
        const locking = container.resolve(Modules.LOCKING)
        await locking.acquire(cartId, { ownerId: "another-workflow", expire: 120 })

        advance(3 * MINUTE_MS)
        try {
          await reconcilePaymentAttempts(container)
        } finally {
          await locking.release(cartId, { ownerId: "another-workflow" })
        }
        const visitedRow = await row(attempt.id)
        expect(visitedRow).toMatchObject({ status: "active", end_reason: null })
        expect(visitedRow.last_reconciled_at).not.toBeNull()
        expect(logged(attempt.id)).toEqual([
          expect.stringMatching(new RegExp(`^reconcile_failed attempt_id=${attempt.id} cause=`)),
        ])
        expect(await sentry.reported(attempt.id)).toEqual([
          { label: "reconcile_failed", value: expect.stringMatching(/acquire lock/) },
        ])
      })

      // Each of these is paid, and a visit to it takes three minutes and more of the store's clock, since
      // Razorpay doesn't answer. Answers what brings Razorpay back.
      function paidInAnOutage(presses: readonly { orderId: string }[]): () => void {
        for (const { orderId } of presses) {
          pay(orderId)
          razorpay.outage(orderId, "down")
        }
        const answered = globalThis.fetch
        globalThis.fetch = (input, init) => {
          if (presses.some(({ orderId }) => String(input).includes(orderId))) {
            advance(1.6 * MINUTE_MS)
          }
          return answered(input, init)
        }
        return () => {
          globalThis.fetch = answered
          for (const { orderId } of presses) razorpay.outage(orderId, "up")
        }
      }
      /** One run: which of these attempts it visited, in its order. */
      const runOver = async (ids: readonly string[]) =>
        (await runReconciler(container))!.flatMap(({ attempt_id }) => {
          const which = ids.indexOf(attempt_id)
          return which < 0 ? [] : [which]
        })

      it("starts no new visit once a run has gone on for five minutes, as while Razorpay is away, and the next run begins with those it left", async () => {
        const waiting = [
          await pressedPay("outage-one"),
          await pressedPay("outage-two"),
          await pressedPay("outage-three"),
        ]
        const back = paidInAnOutage(waiting)
        const mine = waiting.map(({ attempt }) => attempt.id)
        const run = () => runOver(mine)
        const silent = watchForSilence()
        try {
          advance(3 * MINUTE_MS)
          expect(await run()).toEqual([0, 1])
          expect(await silent()).not.toContain(RECONCILER_LOCK_KEY)
          advance(MINUTE_MS)
          expect(await run()).toEqual([2, 0])
          // An hour of it and more: each run ends, so the job never reads as one that has stopped.
          for (let runs = 0; runs < 8; runs += 1) {
            advance(MINUTE_MS)
            await run()
            expect(await silent()).not.toContain(RECONCILER_LOCK_KEY)
          }
        } finally {
          back()
        }

        advance(HOUR_MS)
        await reconcilePaymentAttempts(container)
        for (const id of mine) expect(await row(id)).toMatchObject({ status: "converted" })
      })

      it("begins each run with a payment that waits for a cash order, also while Razorpay is away for others and a run stops at its time", async () => {
        const paid = await pressedPay("cash-instead")
        const others = [
          await pressedPay("away-one"),
          await pressedPay("away-two"),
          await pressedPay("away-three"),
        ]
        // More than half an hour on, so each is visited once an hour. The press for cash stops halfway.
        advance(40 * MINUTE_MS)
        const { result: cash } = await startPaymentAttemptWorkflow(container).run({
          input: { cart_id: paid.cartId, provider: "cod", total_paise: 159800 },
        })
        pay(paid.orderId)
        const back = paidInAnOutage(others)
        const run = () =>
          runOver([...[paid, ...others].map(({ attempt }) => attempt.id), cash.attempt.id])
        try {
          advance(MINUTE_MS)
          expect(await run()).toEqual([0, 1, 2])
          advance(MINUTE_MS)
          expect(await run()).toEqual([0, 3, 4])
          expect(await row(paid.attempt.id)).toMatchObject({ status: "expired" })
          // That run gave the cash press up, so the next can say why the payment goes back.
          advance(MINUTE_MS)
          expect(await run()).toEqual([0])
          expect(await row(paid.attempt.id)).toMatchObject({ status: "refund_pending" })
        } finally {
          back()
        }
      })

      it("takes the last look at an attempt that has ended after its visits to those that haven't", async () => {
        const ended = await pressedPay("last-look")
        pay(ended.orderId)
        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        advance(71 * HOUR_MS)
        const open = await pressedPay("still-open")
        advance(3 * MINUTE_MS)
        await reconcilePaymentAttempts(container)
        // The one that has ended was visited three days ago, and the other two hours ago.
        advance(2 * HOUR_MS)

        const visits = await reconcilePaymentAttempts(container)
        const mine = [ended.attempt.id, open.attempt.id]
        expect(visits.filter(({ attempt_id }) => mine.includes(attempt_id))).toEqual([
          { attempt_id: open.attempt.id, action: "settle" },
          { attempt_id: ended.attempt.id, action: "look" },
        ])
      })
    })
  },
})
