import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, PaymentWebhookEvents } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { CHECKOUT_EVENTS } from "../../src/modules/checkout/attempt"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CatalogFixture } from "../helpers/catalog"
import { eventsHaveRun, forgetLater, runLaterNow } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, type OrderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(300_000)

// The speed that each refund asks Razorpay for (ADR 0199), on the booted backend: an order's own at
// normal speed, whoever asks for it, and at optimum speed the payment that made no order.

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "refund-speed",
  testSuite: ({ api, getContainer }) => {
    describe("the speed of a refund", () => {
      let container: MedusaContainer
      let fixture: CatalogFixture
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let place: OrderPlacer
      let storefront: Record<string, string>

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        storefront = { "x-publishable-api-key": String(publishableKey) }
        const admin = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        place = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin, storefront, fixture, place })
      })
      beforeEach(() => razorpay.reset())
      afterEach(async () => {
        await eventsHaveRun()
        // A case that fails halfway leaves its faults behind.
        jest.restoreAllMocks()
      })

      /** Two of a piece at ₹1,499, paid online. */
      const paidOrder = async () =>
        desk.placedPrepaid({ lines: [{ piece: await desk.piece(), quantity: 2 }] })
      /** Each refund that Razorpay was asked for, in rupees, with the speed asked for. */
      const refundsOf = (razorpayOrder: string) =>
        razorpay
          .refundsOf(razorpayOrder)
          .map(({ amount, speed_requested }) => `${amount / 100} ${speed_requested}`)

      it("is normal for an order's: from Refund, sent again after its bank failed it, after a return, and from Cancel order", async () => {
        const kept = await paidOrder()
        expect((await operator.refund(kept, 500)).status).toBe(200)
        razorpay.refundsOf(desk.razorpayOrderOf(kept))[0]!.status = "failed"
        // The press for its amount sends it again.
        await operator.refund(kept, 500)
        expect(refundsOf(desk.razorpayOrderOf(kept))).toEqual(["500 normal", "500 normal"])

        const returned = await paidOrder()
        const { awb } = await desk.shipped(returned)
        for (const status of ["PICKED UP", "DELIVERED"]) await desk.scanned(awb, status)
        await operator.returned(returned, { goes: [1], locationId: fixture.warehouse_id })
        expect((await operator.refund(returned, 1499)).status).toBe(200)
        expect(refundsOf(desk.razorpayOrderOf(returned))).toEqual(["1499 normal"])

        const cancelled = await paidOrder()
        await operator.pressed(`/admin/orders/${cancelled}/cancel`)
        expect(refundsOf(desk.razorpayOrderOf(cancelled))).toEqual(["2998 normal"])
      })

      describe("of a payment that Medusa gives back, since the making of its order failed", () => {
        /** Pay pressed for a piece whose order's making fails once Razorpay has the money. */
        async function pressedPay() {
          const buyer = await accountHolder(api, storefront)
          const pressed = await place.pressedPay([{ piece: await desk.piece() }], "700029", buyer)
          jest
            .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          return pressed
        }

        it("is optimum when the shopper's own confirm made the order", async () => {
          const { started, pay } = await pressedPay()
          expect((await pay()).confirmed).toMatchObject({ status: "refund_pending", order: null })
          expect(refundsOf(started.razorpay.order_id)).toEqual(["1598 optimum"])
        })

        it("is optimum when Razorpay's event made it, with nothing of the store's around it", async () => {
          const { started } = await pressedPay()
          razorpay.pay({ order_id: started.razorpay.order_id })
          const { body, headers } = razorpay.deliver("order.paid")
          await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
          await forgetLater(container, CHECKOUT_EVENTS.razorpay_paid)
          await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
          expect(refundsOf(started.razorpay.order_id)).toEqual(["1598 optimum"])
        })
      })
    })
  },
})
