import {
  CLIENT_IP_HEADER,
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
import { catalogFixture, createPiece, type CatalogFixture } from "../helpers/catalog"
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

const razorpay = standInRazorpay()
standInShiprocket()

type Pressed = Awaited<ReturnType<OrderPlacer["pressedPay"]>>

medusaIntegrationTestRunner({
  moduleName: "attempt-ends",
  testSuite: ({ api, getContainer }) => {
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
      /** A piece of which there is one, new for each case. */
      const onlyOne = () => {
        ones += 1
        return createPiece(container, fixture, {
          ...{ handle: `only-stole-${ones}`, title: `Kantha Stole ${ones}`, price: 1499 },
          ...{ sku: `KANTHA-STO-${String(ones).padStart(3, "0")}`, stocked: 1 },
        })
      }

      /** Pay pressed for the piece, by an account of its own. */
      const pressedPay = async (piece: Awaited<ReturnType<typeof onlyOne>>): Promise<Pressed> =>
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
    })
  },
})
