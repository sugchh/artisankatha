import {
  AvailabilityResponse,
  CLIENT_IP_HEADER,
  PAYMENT_HOLD_MINUTES,
  PaymentAttemptResponse,
  type PaymentAttemptDTO,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, PaymentWebhookEvents } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { CHECKOUT_EVENTS } from "../../src/modules/checkout/attempt"
import { setupStore } from "../../src/scripts/setup-store"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"
import { eventsHaveRun, forgetLater, runLaterNow } from "../helpers/events"
import { orderPlacer, recordedCaptures, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"

jest.setTimeout(300_000)

// How a payment attempt ends (ADR 0210): the booted backend, and for each case an account of its own and
// a piece of which there is one. Razorpay's stand-in runs in the process, and its books say what the
// store holds. The clock is the store's own, which a case moves forward.

const KOLKATA = "700029"
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const razorpay = standInRazorpay()
standInShiprocket()

type Pressed = Awaited<ReturnType<OrderPlacer["pressedPay"]>>

medusaIntegrationTestRunner({
  moduleName: "attempt-ends",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("a payment attempt", () => {
      let container: MedusaContainer
      let storefront: Record<string, string>
      let placer: OrderPlacer
      let fixture: CatalogFixture
      let restoreClock: () => void = () => {}
      let offset = 0

      const advance = (ms: number) => {
        offset += ms
      }

      let ones = 0
      /** A piece of which there is one, new for each case, with the SKU that the shop shows it by. */
      const onlyOne = () => {
        ones += 1
        return createPiece(container, fixture, {
          ...{ handle: `only-stole-${ones}`, title: `Kantha Stole ${ones}`, price: 1499 },
          ...{ sku: `KANTHA-SAR-${String(ones).padStart(3, "0")}`, stocked: 1 },
        })
      }

      /** Pay pressed for the piece, by an account of its own. */
      const pressedPay = async (piece: CreatedPiece): Promise<Pressed> =>
        placer.pressedPay([{ piece }], KOLKATA, await accountHolder(api, storefront))

      const confirm = async ({ started, as }: Pressed): Promise<PaymentAttemptDTO> => {
        const headers = { ...as.headers, [CLIENT_IP_HEADER]: clientIp() }
        const path = `/store/payment-attempts/${started.attempt_id}/confirm`
        return PaymentAttemptResponse.parse((await api.post(path, {}, { headers })).data)
      }

      /** The attempt as its shopper's page reads it, which settles nothing. */
      const read = async ({ started, as }: Pressed): Promise<PaymentAttemptDTO> => {
        const headers = { ...as.headers, [CLIENT_IP_HEADER]: clientIp() }
        const path = `/store/payment-attempts/${started.attempt_id}`
        return PaymentAttemptResponse.parse((await api.get(path, { headers })).data)
      }

      /** What the shop says of the piece to anybody else. */
      const shopSaysOf = async ({ variant_id }: CreatedPiece): Promise<string> => {
        const path = `/store/availability?variant_id=${variant_id}`
        const { data } = await api.get(path, { headers: storefront })
        return AvailabilityResponse.parse(data).variants[0]!.state
      }

      const deadlineOf = ({ expires_at }: Pick<PaymentAttemptDTO, "expires_at">) =>
        new Date(expires_at).getTime()

      /** A run of the job that finishes late payments: what it did with the attempt. */
      const visit = async ({ started }: Pressed) =>
        (await reconcilePaymentAttempts(container))
          .filter(({ attempt_id }) => attempt_id === started.attempt_id)
          .map(({ action }) => action)

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        fixture = await catalogFixture(container)
      })

      beforeEach(() => {
        offset = 0
        razorpay.reset()
      })

      // As in paid-attempts.spec.ts: the stand-in numbers its orders anew for each case.
      afterEach(async () => {
        await forgetLater(container, CHECKOUT_EVENTS.razorpay_paid)
        await forgetLater(container, PaymentWebhookEvents.WebhookReceived)
        await eventsHaveRun()
      })

      afterAll(() => restoreClock())

      // Razorpay's own list of an order's payments decides, whatever a browser wrote beside it.
      describe("whose payment session holds details that Razorpay didn't sign", () => {
        const UNSIGNED = {
          razorpay_payment_id: "pay_Unsigned01",
          razorpay_signature: "0".repeat(64),
        }

        /** A browser writes to the bag's payment session, on Medusa's own route. */
        async function written({ cartId, as }: Pressed, client_data: object): Promise<void> {
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "cart",
            fields: ["payment_collection.id", "payment_collection.payment_sessions.id"],
            filters: { id: cartId },
          })
          const { id, payment_sessions } = data[0]!.payment_collection!
          const session = payment_sessions![0]!.id
          const path = `/store/payment-collections/${id}/payment-sessions/${session}`
          await api.post(path, { client_data }, as)
        }

        it.each([
          ["its shopper's confirm", (pressed: Pressed) => confirm(pressed)],
          [
            "Razorpay's event",
            async () => {
              const { body, headers } = razorpay.deliver("order.paid")
              await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
              await forgetLater(container, CHECKOUT_EVENTS.razorpay_paid)
              await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
            },
          ],
          [
            "the job's visit",
            async (pressed: Pressed) => {
              advance(3 * MINUTE)
              await visit(pressed)
            },
          ],
        ])(
          "becomes the order that was paid for, with one capture, at %s",
          async (_, settledBy: (pressed: Pressed) => Promise<unknown>) => {
            const pressed = await pressedPay(await onlyOne())
            await written(pressed, UNSIGNED)
            const paid = razorpay.pay({ order_id: pressed.started.razorpay.order_id })

            await settledBy(pressed)

            const answer = await confirm(pressed)
            expect(answer).toMatchObject({ status: "converted", late: false })
            expect(await recordedCaptures(container, answer.order!.id)).toEqual([pressed.total])
            const payments = await container.resolve(Modules.PAYMENT).listPayments({})
            const { data } = payments.find(
              (one) => one.data?.razorpay_order_id === paid.order_id && one.captured_at
            )!
            expect(data).toMatchObject({ razorpay_payment_id: paid.id })
            expect(JSON.stringify(data)).not.toContain("Unsigned")
          }
        )
      })

      // Razorpay holds the money and refuses the store's capture, so no order can be made yet.
      describe("whose order can't be made", () => {
        async function paidInVain(piece?: CreatedPiece) {
          const pressed = await pressedPay(piece ?? (await onlyOne()))
          const { started } = pressed
          const { order_id } = started.razorpay
          const payment = razorpay.pay({ order_id, status: "authorized" })
          /** What one more confirm answers, the capture refused again. */
          const confirmInVain = async () => {
            razorpay.captureFault(order_id, "refused")
            return confirm(pressed)
          }
          /** The job visits it, the capture refused again. */
          const visitInVain = async () => {
            razorpay.captureFault(order_id, "refused")
            expect(await visit(pressed)).toEqual(["settle"])
            expect(await read(pressed)).toMatchObject({ status: "settling", order: null })
          }
          /** The attempt was made, and paid for, so long ago that its 72 hours end this far from now. */
          const endsIn = async (ms: number) => {
            const made = Date.now() + offset + ms - 72 * HOUR - PAYMENT_HOLD_MINUTES * MINUTE
            await dbConnection.raw(`update payment_attempt set created_at = ? where id = ?`, [
              ...[new Date(made), started.attempt_id],
            ])
            payment.created_at = Math.floor(made / 1_000)
          }
          return { ...pressed, order_id, confirmInVain, visitInVain, endsIn }
        }

        /** Two minutes, and the moment in which the database wrote the attempt. */
        const MOST_PAST_THE_FIRST = 2 * MINUTE + 1_000

        it("holds its piece until two minutes after its first deadline at the most, and is refunded once another shopper has it", async () => {
          const piece = await onlyOne()
          const paid = await paidInVain(piece)
          for (let minute = 1; minute <= 14; minute += 1) {
            advance(MINUTE)
            const answer = await paid.confirmInVain()
            expect(answer).toMatchObject({ status: "settling", order: null })
            const past = deadlineOf(answer) - deadlineOf(paid.started)
            expect(past).toBeLessThanOrEqual(MOST_PAST_THE_FIRST)
          }

          const other = await pressedPay(piece)
          expect(other.started).toMatchObject({ status: "active" })
          expect(await confirm(paid)).toMatchObject({
            ...{ status: "refund_pending", refund_reason: "unavailable", order: null },
          })
          expect((await other.pay()).confirmed).toMatchObject({ status: "converted" })
        })

        // Its shopper closed the page after paying, so the job alone comes back to it.
        it("holds its piece no longer for the job's visits: another shopper buys it from two minutes after its first deadline on, and the money goes back", async () => {
          const piece = await onlyOne()
          const paid = await paidInVain(piece)
          advance(MINUTE)
          for (let minute = 3; minute <= 11; minute += 2) {
            advance(2 * MINUTE)
            await paid.visitInVain()
          }
          expect(await shopSaysOf(piece)).toBe("temporarily_reserved")

          advance(MOST_PAST_THE_FIRST - MINUTE)
          expect(await shopSaysOf(piece)).toBe("in_stock")
          for (const later of [MINUTE, HOUR, HOUR]) {
            advance(later)
            await paid.visitInVain()
            expect(await shopSaysOf(piece)).toBe("in_stock")
          }

          const other = await pressedPay(piece)
          expect((await other.pay()).confirmed).toMatchObject({ status: "converted", late: false })
          expect(razorpay.refundsOf(paid.order_id)).toEqual([])
          advance(HOUR)
          expect(await visit(paid)).toEqual(["settle"])
          expect(await read(paid)).toMatchObject({
            ...{ status: "refund_pending", refund_reason: "unavailable", order: null },
          })
          expect(razorpay.refundsOf(paid.order_id)).toMatchObject([
            { amount: paid.started.amount_paise, receipt: `late_${paid.started.attempt_id}` },
          ])
        })

        it("ends 72 hours after its first deadline: its money goes back, and its piece is on sale", async () => {
          const piece = await onlyOne()
          const paid = await paidInVain(piece)
          const confirmEachMinute = async (minutes: number) => {
            for (let minute = 1; minute <= minutes; minute += 1) {
              advance(MINUTE)
              expect(await paid.confirmInVain()).toMatchObject({ status: "settling", order: null })
            }
          }
          // Its first 14 minutes, and then the last ones of its 72 hours.
          await confirmEachMinute(14)
          await paid.endsIn(3 * MINUTE)
          await confirmEachMinute(2)
          expect(razorpay.refundsOf(paid.order_id)).toEqual([])

          // Once they are over a confirm changes nothing, and the job's last look ends it.
          for (let minute = 1; minute <= 2; minute += 1) {
            advance(MINUTE)
            expect(await confirm(paid)).toMatchObject({ status: "settling", order: null })
          }
          expect(await visit(paid)).toEqual(["close"])
          expect(await read(paid)).toMatchObject({
            ...{ status: "refund_pending", refund_reason: "order_not_made", order: null },
          })
          expect(razorpay.refundsOf(paid.order_id)).toMatchObject([
            { amount: paid.started.amount_paise, receipt: `late_${paid.started.attempt_id}` },
          ])
          expect((await pressedPay(piece)).started).toMatchObject({ status: "active" })
        })

        it("has a last look of its own, and is refunded by it, when its 72 hours end during another visit", async () => {
          const paid = await paidInVain()
          await paid.endsIn(MINUTE)
          const making = jest
            .spyOn(container.resolve(Modules.ORDER), "createOrders")
            .mockImplementation(() => {
              advance(2 * MINUTE)
              return Promise.reject(new Error("Connection terminated unexpectedly"))
            })
          try {
            expect(await visit(paid)).toEqual(["settle"])
          } finally {
            making.mockRestore()
          }
          expect(await read(paid)).toMatchObject({ status: "settling", order: null })

          advance(HOUR)
          expect(await visit(paid)).toEqual(["close"])
          expect(await read(paid)).toMatchObject({
            ...{ status: "refund_pending", refund_reason: "order_not_made", order: null },
          })
          expect(razorpay.refundsOf(paid.order_id)).toHaveLength(1)
        })

        it("becomes the order once it can be made, in the last hour too, while nobody else has the piece", async () => {
          const paid = await paidInVain()
          advance(MINUTE)
          expect(await paid.confirmInVain()).toMatchObject({ status: "settling", order: null })
          await paid.endsIn(HOUR)

          const answer = await confirm(paid)
          expect(answer).toMatchObject({ status: "converted", order: { id: expect.any(String) } })
          expect(await recordedCaptures(container, answer.order!.id)).toEqual([paid.total])
          expect(razorpay.refundsOf(paid.order_id)).toEqual([])
        })

        // The last case of the file: the other shopper's attempt stays unpaid, and the stand-in numbers
        // its orders anew for each case.
        it("becomes the order at a visit of the job's, though another shopper held its piece in between and didn't pay", async () => {
          const piece = await onlyOne()
          const paid = await paidInVain(piece)
          advance(HOUR)
          await paid.visitInVain()
          expect(await shopSaysOf(piece)).toBe("in_stock")
          expect((await pressedPay(piece)).started).toMatchObject({ status: "active" })
          expect(await shopSaysOf(piece)).toBe("temporarily_reserved")

          advance(HOUR)
          expect(await visit(paid)).toEqual(["settle"])
          const answer = await read(paid)
          expect(answer).toMatchObject({ status: "converted", late: true })
          expect(await recordedCaptures(container, answer.order!.id)).toEqual([paid.total])
          expect(razorpay.refundsOf(paid.order_id)).toEqual([])
          expect(await shopSaysOf(piece)).toBe("sold_out")
        })
      })
    })
  },
})
