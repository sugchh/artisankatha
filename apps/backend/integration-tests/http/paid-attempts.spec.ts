import {
  CLIENT_IP_HEADER,
  PaymentAttemptResponse,
  toPaise,
  type PaymentAttemptDTO,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { setupStore } from "../../src/scripts/setup-store"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { orderPlacer, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { sentWith } from "../helpers/ses"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp, shopper } from "../helpers/shopper"

jest.setTimeout(300_000)

// What becomes of the money of a payment attempt, however its payment and its bag met (ADR 0169):
// the booted backend, a bag and an account of its own for each case, and Razorpay's stand-in in the
// process, whose books say what the store holds. Each case ends with an order that the money stands
// for, or with the money given back once, or with the operator told. The job that finishes late
// payments is run by the case, on a clock that it moves forward.

const KOLKATA = "700029"
const MINUTE = 60_000

const razorpay = standInRazorpay()
standInShiprocket()

type Caller = Readonly<{ headers: Record<string, string> }>
type Pressed = Awaited<ReturnType<OrderPlacer["pressedPay"]>> & Readonly<{ email: string }>

medusaIntegrationTestRunner({
  moduleName: "paid-attempts",
  testSuite: ({ api, getContainer }) => {
    describe("the money of a payment attempt", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let storefront: Record<string, string>
      let placer: OrderPlacer
      let piece: CreatedPiece
      let other: CreatedPiece
      let restoreClock: () => void = () => {}
      let offset = 0
      let sentry: ReturnType<typeof recordSentry>
      let errors: jest.SpyInstance

      const advance = (ms: number) => {
        offset += ms
      }
      const row = async (id: string) => (await checkout.listPaymentAttempts({ id }))[0]!
      const visit = async (id: string) =>
        (await reconcilePaymentAttempts(container)).filter(({ attempt_id }) => attempt_id === id)

      /** Pay pressed by an account of its own, and the address its emails go to. */
      async function pressedPay(): Promise<Pressed> {
        const { email } = shopper()
        const who = await accountHolder(api, storefront, email)
        return { ...(await placer.pressedPay([{ piece }], KOLKATA, who)), email }
      }

      /** Pay pressed again for the bag as it now stands. */
      async function pressAgain({ cartId, as }: Pressed): Promise<PaymentAttemptDTO> {
        const { data: shown } = await api.get(`/store/carts/${cartId}?fields=total`, as)
        const { data } = await api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider: "razorpay", total_paise: toPaise(Number(shown.cart.total)) },
          { headers: { ...as.headers, [CLIENT_IP_HEADER]: clientIp() } }
        )
        return PaymentAttemptResponse.parse(data)
      }

      const confirm = async (attemptId: string, as: Caller): Promise<PaymentAttemptDTO> =>
        PaymentAttemptResponse.parse(
          (await api.post(`/store/payment-attempts/${attemptId}/confirm`, {}, as)).data
        )

      /** A second piece goes into the bag and comes out again, as in another tab. */
      async function changedAndPutBack({ cartId, as }: Pressed): Promise<void> {
        const line = { variant_id: other.variant_id, quantity: 1 }
        const { data } = await api.post(`/store/carts/${cartId}/line-items`, line, as)
        const added = data.cart.items.find(
          ({ variant_id }: { variant_id: string }) => variant_id === other.variant_id
        )
        await api.delete(`/store/carts/${cartId}/line-items/${added.id}`, as)
      }

      /** The orders a cart became. */
      async function ordersOf(cartId: string): Promise<string[]> {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order_cart",
          fields: ["order_id"],
          filters: { cart_id: cartId },
        })
        return data.map(({ order_id }) => String(order_id))
      }

      /** What Razorpay gave back of an order's payments: each refund's amount and receipt. */
      const givenBack = (orderId: string) =>
        razorpay.refundsOf(orderId).map(({ amount, receipt }) => ({ amount, receipt }))

      const refundEmails = (email: string) => sentWith(email, "payment-refunded-unavailable")

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        sentry = recordSentry()
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        const fixture = await catalogFixture(container)
        const stocked = { stocked: 50 }
        piece = await createPiece(container, fixture, {
          ...{ handle: "paid-stole", title: "Kantha Stole", sku: "KANTHA-STO-001", price: 1499 },
          ...stocked,
        })
        other = await createPiece(container, fixture, {
          ...{ handle: "paid-cover", title: "Kantha Cover", sku: "KANTHA-CUS-001", price: 499 },
          ...stocked,
        })
      })

      beforeEach(() => {
        offset = 0
        razorpay.reset()
        errors.mockClear()
      })

      afterAll(async () => {
        restoreClock()
        errors.mockRestore()
        await sentry.close()
      })

      describe("a bag that was changed and put back", () => {
        it("makes the order when Pay is pressed again: a new payment is started, and the old one's is gone", async () => {
          const pressed = await pressedPay()
          const { cartId, as, started } = pressed
          await changedAndPutBack(pressed)

          const again = await pressAgain(pressed)
          expect(again.attempt_id).not.toBe(started.attempt_id)
          expect(again.razorpay!.order_id).not.toBe(started.razorpay.order_id)
          expect(await row(started.attempt_id)).toMatchObject({
            status: "expired",
            end_reason: "superseded",
          })

          razorpay.pay({ order_id: again.razorpay!.order_id })
          const confirmed = await confirm(again.attempt_id, as)
          expect(confirmed.status).toBe("converted")
          expect(await ordersOf(cartId)).toEqual([confirmed.order!.id])
          expect(givenBack(again.razorpay!.order_id)).toEqual([])
        })

        it("gives a payment back at once that came while it was changed, and says why", async () => {
          const pressed = await pressedPay()
          const { cartId, as, started, email } = pressed
          await changedAndPutBack(pressed)
          razorpay.pay({ order_id: started.razorpay.order_id })

          expect((await confirm(started.attempt_id, as)).status).toBe("refund_pending")
          expect(await ordersOf(cartId)).toEqual([])
          const whole = { amount: 159800, receipt: `late_${started.attempt_id}` }
          expect(givenBack(started.razorpay.order_id)).toEqual([whole])
          await eventsHaveRun()
          const [told, ...more] = await refundEmails(email)
          expect(told!.text).toContain("Your bag changed while you paid")
          expect(more).toEqual([])
          expect(await sentry.reported(started.attempt_id)).toEqual([])
        })

        it("gives back the payment of an attempt that this left settling before the store looked for it", async () => {
          const pressed = await pressedPay()
          const { started } = pressed
          await changedAndPutBack(pressed)
          razorpay.pay({ order_id: started.razorpay.order_id })
          const last_error = "Payment sessions are required to complete cart"
          await checkout.updatePaymentAttempts({
            ...{ id: started.attempt_id, status: "settling", last_error },
          })

          advance(3 * MINUTE)
          expect(await visit(started.attempt_id)).toHaveLength(1)
          expect((await row(started.attempt_id)).status).toBe("refund_pending")
          expect(givenBack(started.razorpay.order_id)).toHaveLength(1)
          advance(3 * MINUTE)
          await visit(started.attempt_id)
          expect((await row(started.attempt_id)).status).toBe("refunded")
          expect(givenBack(started.razorpay.order_id)).toHaveLength(1)
        })
      })
    })
  },
})
