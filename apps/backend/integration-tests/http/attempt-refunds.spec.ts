import {
  CLIENT_IP_HEADER,
  PaymentAttemptResponse,
  istDate,
  type PaymentAttemptDTO,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { now, overrideClock } from "../../src/lib/clock"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { runCompareRazorpay } from "../../src/scripts/compare-razorpay"
import { runRefundAttempt } from "../../src/scripts/refund-attempt"
import { setupStore } from "../../src/scripts/setup-store"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { orderPlacer, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay, type RefundMode } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { sentWith } from "../helpers/ses"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"

jest.setTimeout(300_000)

// The refund of a payment that made no order, when it doesn't go at once (ADR 0200): the booted backend,
// and for each case an account whose bag changed while it paid. Razorpay's stand-in runs in the process,
// and its books say what went back. The clock is the store's own, which a case moves forward to the
// job's later runs.

const KOLKATA = "700029"
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "attempt-refunds",
  testSuite: ({ api, getContainer }) => {
    describe("the refund of a payment that made no order", () => {
      let container: MedusaContainer
      let storefront: Record<string, string>
      let placer: OrderPlacer
      let piece: CreatedPiece
      let other: CreatedPiece
      let sentry: ReturnType<typeof recordSentry>
      let logged: { line: string; day: string }[] = []
      let errors: jest.SpyInstance
      let restoreClock: () => void = () => {}
      let offset = 0

      const advance = (ms: number) => {
        offset += ms
      }

      /** Pay pressed for a bag that changed since, whose refund meets Razorpay in this way. */
      async function changedAfterPay(mode: RefundMode) {
        const { email } = shopper()
        const owner = await accountHolder(api, storefront, email)
        const { cartId, as, started, pay } = await placer.pressedPay([{ piece }], KOLKATA, owner)
        const { attempt_id } = started
        const order_id: string = started.razorpay.order_id
        await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: other.variant_id, quantity: 1 },
          as
        )
        razorpay.refundMode(order_id, mode)
        return {
          attempt_id,
          order_id,
          /** The payment, and what its shopper's confirm answers. */
          pay: async () => (await pay()).confirmed as PaymentAttemptDTO,
          whole: { amount: Number(started.amount_paise), receipt: `late_${attempt_id}` },
          /** The attempt as its shopper's page reads it. */
          read: async (): Promise<PaymentAttemptDTO> => {
            const headers = { ...as.headers, [CLIENT_IP_HEADER]: clientIp() }
            const { data } = await api.get(`/store/payment-attempts/${attempt_id}`, { headers })
            return PaymentAttemptResponse.parse(data)
          },
          /** The emails about the refund that reached the shopper. */
          emails: async () => {
            await eventsHaveRun()
            return sentWith(email, "payment-refunded-unavailable")
          },
          /** A run of the job that finishes late payments, so much later: whether it came to this one. */
          runAfter: async (ms: number): Promise<boolean> => {
            advance(ms)
            const visits = await reconcilePaymentAttempts(container)
            return visits.some((visit) => visit.attempt_id === attempt_id)
          },
        }
      }

      /** The refunds that the store asked Razorpay for, whatever it answered. */
      const asked = () => razorpay.asked.filter(({ call }) => call.endsWith("/refund")).length

      /**
       * The days in India on which the operator was told that the refund failed, one for each time. The log has
       * every report, where Sentry's own limit counts by this machine's day.
       */
      const daysTold = (attempt_id: string) =>
        logged.flatMap(({ line, day }) =>
          line.startsWith(`refund_failed attempt_id=${attempt_id} `) ? [day] : []
        )

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        sentry = recordSentry()
        const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
        const error = logger.error.bind(logger)
        errors = jest.spyOn(logger, "error").mockImplementation((line) => {
          logged.push({ line: String(line), day: istDate(now()) })
          error(line)
        })
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        const fixture = await catalogFixture(container)
        const many = (n: number) => ({
          ...{ handle: `stole-${n}`, title: `Kantha Stole ${n}`, price: 1499 },
          ...{ sku: `KANTHA-STO-00${n}`, stocked: 50 },
        })
        piece = await createPiece(container, fixture, many(1))
        other = await createPiece(container, fixture, many(2))
      })

      beforeEach(() => {
        offset = 0
        logged = []
        razorpay.reset()
      })

      afterAll(async () => {
        restoreClock()
        errors.mockRestore()
        await sentry.close()
      })

      it("goes an hour after Razorpay refused it, once, with one email, and the attempt ends as refunded", async () => {
        const paid = await changedAfterPay("refused")
        const refused = {
          status: "refund_failed",
          refund_reason: "bag_changed",
          refund_delayed: true,
        }
        expect(await paid.pay()).toMatchObject({ ...refused, order: null })
        expect(await paid.read()).toMatchObject(refused)
        expect(await paid.emails()).toEqual([])

        razorpay.refundMode(paid.order_id, "processed")
        expect(await paid.runAfter(59 * MINUTE)).toBe(false)
        expect(await paid.runAfter(MINUTE)).toBe(true)
        expect(razorpay.refundsOf(paid.order_id)).toMatchObject([paid.whole])
        expect(await paid.read()).not.toHaveProperty("refund_delayed")
        expect(await paid.emails()).toHaveLength(1)

        await paid.runAfter(HOUR)
        expect((await paid.read()).status).toBe("refunded")
        expect(await paid.runAfter(DAY)).toBe(false)
        expect(razorpay.refundsOf(paid.order_id)).toHaveLength(1)
        expect(await paid.emails()).toHaveLength(1)
      })

      it("is tried once an hour for three days and then once a day, for 30 days from the first refusal, though the payment had waited three days itself, and is told once each day", async () => {
        const paid = await changedAfterPay("refused")
        razorpay.pay({ order_id: paid.order_id })
        // Nobody came for the payment until the attempt's own 72 hours were over.
        expect(await paid.runAfter(72 * HOUR + 11 * MINUTE)).toBe(true)
        expect((await paid.read()).status).toBe("refund_failed")
        const first = asked()

        for (let hour = 1; hour < 72; hour += 1) expect(await paid.runAfter(HOUR)).toBe(true)
        expect(asked()).toBe(first + 71)
        expect(await paid.runAfter(HOUR)).toBe(false)
        expect(await paid.runAfter(22 * HOUR)).toBe(false)
        for (let day = 4; day <= 29; day += 1) {
          expect(await paid.runAfter(day === 4 ? HOUR : DAY)).toBe(true)
        }
        expect(asked()).toBe(first + 71 + 26)
        expect(await paid.runAfter(23 * HOUR)).toBe(false)

        const days = daysTold(paid.attempt_id)
        const [firstDay, lastDay] = [days[0]!, days.at(-1)!]
        expect(new Set(days).size).toBe(days.length)
        expect((Date.parse(lastDay) - Date.parse(firstDay)) / DAY).toBe(days.length - 1)
        expect(days.length).toBeGreaterThanOrEqual(29)

        // The 30 days are over, and the operator's own press still sends it.
        expect(await paid.runAfter(2 * DAY)).toBe(false)
        expect(razorpay.refundsOf(paid.order_id)).toEqual([])
        razorpay.refundMode(paid.order_id, "processed")
        await runRefundAttempt(container, paid.attempt_id)
        expect(razorpay.refundsOf(paid.order_id)).toMatchObject([paid.whole])
      })

      it("goes once when Razorpay's answer to a later try was lost, though its list didn't have it for a while", async () => {
        const paid = await changedAfterPay("refused")
        await paid.pay()
        razorpay.refundMode(paid.order_id, "unlisted")
        for (let hour = 1; hour <= 2; hour += 1) {
          await paid.runAfter(HOUR)
          expect((await paid.read()).status).toBe("refund_failed")
        }
        expect(await paid.emails()).toEqual([])

        razorpay.refundMode(paid.order_id, "processed")
        await paid.runAfter(HOUR)
        await paid.runAfter(HOUR)
        expect((await paid.read()).status).toBe("refunded")
        expect(razorpay.refundsOf(paid.order_id)).toMatchObject([paid.whole])
        expect(await paid.emails()).toHaveLength(1)
      })

      it("is told once Razorpay hasn't answered for an hour, and then tried and told like one that it refused", async () => {
        const paid = await changedAfterPay("away")
        expect(await paid.pay()).toMatchObject({ status: "refund_pending" })
        await paid.runAfter(3 * MINUTE)
        await paid.runAfter(56 * MINUTE)
        expect((await paid.read()).status).toBe("refund_pending")
        expect(daysTold(paid.attempt_id)).toEqual([])

        await paid.runAfter(HOUR)
        expect((await paid.read()).status).toBe("refund_failed")
        for (let day = 1; day <= 3; day += 1) {
          expect(daysTold(paid.attempt_id)).toHaveLength(day)
          await paid.runAfter(DAY)
        }

        razorpay.refundMode(paid.order_id, "processed")
        expect(await paid.runAfter(DAY)).toBe(true)
        expect(razorpay.refundsOf(paid.order_id)).toMatchObject([paid.whole])
        expect(await paid.emails()).toHaveLength(1)
      })

      it("is tried and told the same way when nothing could be sent, since the store hadn't kept which payment it is", async () => {
        const paid = await changedAfterPay("processed")
        const payment = razorpay.pay({ order_id: paid.order_id })
        const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        const { attempt_id: id } = paid
        await checkout.updatePaymentAttempts({
          ...{ id, status: "refund_pending", last_error: "attempt_superseded" },
          refund_receipt: paid.whole.receipt,
        })
        await paid.runAfter(3 * MINUTE)
        expect((await paid.read()).status).toBe("refund_failed")
        expect(daysTold(id)).toHaveLength(1)
        expect(await paid.runAfter(DAY)).toBe(true)
        expect(daysTold(id)).toHaveLength(2)
        expect(new Set(await sentry.issuesOf(id, "attempt_id")).size).toBe(2)

        await checkout.updatePaymentAttempts({ id, razorpay_payment_id: payment.id })
        expect(await paid.runAfter(HOUR)).toBe(true)
        expect(razorpay.refundsOf(paid.order_id)).toMatchObject([paid.whole])
        expect(await paid.emails()).toHaveLength(1)
      })

      it("is left to the store on compare-razorpay's list while the job tries it, and is the operator's there once it doesn't", async () => {
        const kindsOf = async (order_id: string) => {
          const since = new Date(now().getTime() - 40 * DAY)
          const { differences } = await runCompareRazorpay(container, since)
          return differences.flatMap(({ kind, held }) =>
            held.razorpay_order_id === order_id ? [kind] : []
          )
        }
        const refused = await changedAfterPay("refused")
        await refused.pay()
        expect(await kindsOf(refused.order_id)).toEqual(["waits"])
        advance(31 * DAY)
        expect(await kindsOf(refused.order_id)).toEqual(["unknown"])

        const failed = await changedAfterPay("failed")
        await failed.pay()
        await failed.runAfter(3 * MINUTE)
        expect((await failed.read()).status).toBe("refund_failed")
        expect(await kindsOf(failed.order_id)).toEqual(["unknown"])
      })

      describe("that Razorpay took and failed afterwards", () => {
        it("is never sent again by the job, is told once a day, and goes when the operator runs refund-attempt", async () => {
          const paid = await changedAfterPay("failed")
          expect(await paid.pay()).toMatchObject({ status: "refund_pending" })
          await paid.runAfter(3 * MINUTE)
          const failed = await paid.read()
          expect(failed).toMatchObject({ status: "refund_failed", refund_reason: "bag_changed" })
          expect(failed).not.toHaveProperty("refund_delayed")
          razorpay.refundMode(paid.order_id, "processed")

          const told = daysTold(paid.attempt_id)
          expect(told).toHaveLength(1)
          for (let day = 1; day <= 4; day += 1) {
            await paid.runAfter(DAY)
            expect(daysTold(paid.attempt_id)).toHaveLength(1 + day)
            // The attempt's 72 hours are over just after the third, and its last look comes first (ADR 0190).
            if (day === 3) await paid.runAfter(10 * MINUTE)
          }
          expect(asked()).toBe(1)
          expect((await paid.read()).status).toBe("refund_failed")

          await runRefundAttempt(container, paid.attempt_id)
          await paid.runAfter(HOUR)
          expect((await paid.read()).status).toBe("refunded")
          const { amount, receipt } = paid.whole
          expect(razorpay.refundsOf(paid.order_id)).toMatchObject([
            { status: "failed", amount, receipt },
            { status: "processed", amount, receipt: `${receipt}_2` },
          ])
          expect(await paid.emails()).toHaveLength(1)
        })

        it("isn't sent again by the job either when the store never heard that it was taken", async () => {
          const paid = await changedAfterPay("unlisted")
          expect(await paid.pay()).toMatchObject({ status: "refund_pending" })
          expect(razorpay.refundsOf(paid.order_id)).toMatchObject([paid.whole])

          razorpay.refundMode(paid.order_id, "failed")
          await paid.runAfter(3 * MINUTE)
          expect(daysTold(paid.attempt_id)).toHaveLength(1)
          expect(await paid.runAfter(HOUR)).toBe(true)
          expect((await paid.read()).status).toBe("refund_failed")
          expect(razorpay.refundsOf(paid.order_id)).toHaveLength(1)
        })

        it("is told no more once the whole payment went back from Razorpay's dashboard", async () => {
          const paid = await changedAfterPay("failed")
          await paid.pay()
          await paid.runAfter(3 * MINUTE)
          expect((await paid.read()).status).toBe("refund_failed")

          razorpay.refundMode(paid.order_id, "processed")
          const [{ payment_id }] = razorpay.refundsOf(paid.order_id)
          razorpay.made(payment_id, paid.whole.amount)
          await paid.runAfter(HOUR)
          await paid.runAfter(HOUR)
          expect((await paid.read()).status).toBe("refunded")
          expect(asked()).toBe(1)
          expect(daysTold(paid.attempt_id)).toHaveLength(1)
        })
      })
    })
  },
})
