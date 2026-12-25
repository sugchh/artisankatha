import { AccountOrdersResponse, OrderViewResponse, istDate, toPaise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { setupStore } from "../../src/scripts/setup-store"
import { issueInvoiceWorkflow } from "../../src/workflows/invoicing/issue-invoice"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { reachGoogleFake, signInWithGoogle, type GoogleFake } from "../helpers/google"
import { capturedOnDelivery, orderPlacer, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(600_000)

// An account's orders (ADR 0136): two customers signed in through the Google fake, each with orders
// placed by cash on delivery from a bag moved to them as signing in moves it. The account's list
// is the store's own route, newest first and ten at a time, each order as its own page shows it;
// each order's view is the store's route on the order view, a cancelled order with its state, and
// its invoice once issued; another customer's order, and its invoice, are 404. An order's total
// stays what its payment was charged, and each refund the operator makes through Admin's own
// routes, the cancel's through Razorpay's stand-in, a partial one, and the UPI refund of a
// delivered cash-on-delivery order recorded with its UTR, is a refund of its own with the day it
// started, never a discount.

type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

const KOLKATA = "700029"

// Every request to Razorpay goes to this stand-in, and an order asks Shiprocket's about its
// delivery PIN code. Shiprocket's passes every other request on to Razorpay's.
const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "account-orders",
  testSuite: ({ api, getContainer }: { api: Api; getContainer: () => MedusaContainer }) => {
    describe("an account's orders", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let placedCod: OrderPlacer["placedCod"]
      let placedPrepaid: OrderPlacer["placedPrepaid"]
      let piece: Awaited<ReturnType<typeof createPiece>>
      let google: GoogleFake
      let asha: Record<string, string>
      let ravi: Record<string, string>
      let ashaOrders: string[] = []
      let raviOrder: string

      const signedIn = () => signInWithGoogle(api, headers)

      const ordersPage = (owner: Record<string, string>, page: number) =>
        api.get(`/store/customers/me/orders?page=${page}`, {
          headers: { ...headers, ...owner },
          validateStatus: () => true,
        })

      const view = (owner: Record<string, string>, orderId: string, suffix = "") =>
        api.get(`/store/customers/me/orders/${orderId}${suffix}`, {
          headers: { ...headers, ...owner },
          validateStatus: () => true,
        })

      beforeAll(async () => {
        container = getContainer()
        google = reachGoogleFake()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        ;({ placedCod, placedPrepaid } = orderPlacer({
          api,
          headers,
          regionId: regions[0]!.id,
          razorpay,
        }))
        const fixture = await catalogFixture(container)
        piece = await createPiece(container, fixture, {
          handle: "account-orders-stole",
          title: "Kantha stole",
          sku: "KANTHA-STO-001",
          price: 1250,
          stocked: 30,
        })
        asha = await signedIn()
        ravi = await signedIn()
        // Twelve orders, oldest first, so the list's second page holds two.
        for (let index = 0; index < 12; index += 1) {
          ashaOrders.push(await placedCod([{ piece }], KOLKATA, asha))
        }
        raviOrder = await placedCod([{ piece }], KOLKATA, ravi)
      })

      afterAll(() => {
        google.restore()
      })

      it("lists the account's own orders, newest first, ten at a time", async () => {
        const first = AccountOrdersResponse.parse((await ordersPage(asha, 1)).data)
        const second = AccountOrdersResponse.parse((await ordersPage(asha, 2)).data)

        expect([first.has_older, second.has_older]).toEqual([true, false])
        const newestFirst = [...ashaOrders].reverse()
        expect(first.orders.map((order: { id: string }) => order.id)).toEqual(
          newestFirst.slice(0, 10)
        )
        expect(second.orders.map((order: { id: string }) => order.id)).toEqual(
          newestFirst.slice(10)
        )
        expect(first.orders.map((order: { id: string }) => order.id)).not.toContain(raviOrder)
      })

      it("shows an order as the order link's page does, and another customer's order as none", async () => {
        const own = await view(asha, ashaOrders[0]!)
        expect(own.status).toBe(200)
        const order = OrderViewResponse.parse(own.data)
        expect(order).toMatchObject({ stage: "placed", payment_method: "cod" })
        expect(order.items[0]).toMatchObject({ title: "Kantha stole", quantity: 1 })

        expect((await view(ravi, ashaOrders[0]!)).status).toBe(404)
        expect((await view(asha, raviOrder)).status).toBe(404)
        expect((await view(asha, "order_01NOTHINGHERE0000000000")).status).toBe(404)
      })

      it("shows a cancelled order with its state", async () => {
        const admin = await signInOperator(container, api)
        const cancelled = await api.post(
          `/admin/orders/${ashaOrders[1]}/cancel`,
          {},
          {
            headers: admin,
            validateStatus: () => true,
          }
        )
        expect(cancelled.status).toBe(200)

        const order = OrderViewResponse.parse((await view(asha, ashaOrders[1]!)).data)

        expect(order.stage).toBe("cancelled")
      })

      let admin: Record<string, string> | undefined

      /** An Admin request as the dashboard sends it, which must succeed. */
      const operator = async (path: string, body: unknown = {}) => {
        admin ??= await signInOperator(container, api)
        const response = await api.post(path, body, {
          headers: admin,
          validateStatus: () => true,
        })
        if (response.status !== 200) {
          throw new Error(`${path} answered ${response.status}: ${response.data?.message}`)
        }
        return response.data
      }

      /** The order's one payment's id. */
      const paymentOf = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.id"],
          filters: { id: orderId },
        })
        return String(data[0]?.payment_collections?.[0]?.payments?.[0]?.id)
      }

      /** The order's sums as its own page reads them, which add up to the total. */
      const sumsOf = (order: ReturnType<typeof OrderViewResponse.parse>) => {
        const { subtotal_paise, discount_paise, delivery_paise, total_paise } = order.totals
        expect(subtotal_paise - discount_paise + delivery_paise).toBe(total_paise)
        return order.totals
      }

      /** The IST day a refund made now starts on, as the buyer's pages name it. */
      const today = () => istDate(new Date())

      it("keeps a cancelled online order's total at what was charged, with the cancel's refund of all of it on its own line", async () => {
        const meera = await signedIn()
        const { order_id, charged } = await placedPrepaid([{ piece }], KOLKATA, meera)
        const before = OrderViewResponse.parse((await view(meera, order_id)).data)
        expect(sumsOf(before)).toMatchObject({ discount_paise: 0, total_paise: charged })
        expect(before.refunds).toEqual([])

        // Admin's Cancel order refunds the captured payment through Razorpay.
        await operator(`/admin/orders/${order_id}/cancel`)

        const order = OrderViewResponse.parse((await view(meera, order_id)).data)
        expect(order.stage).toBe("cancelled")
        expect(sumsOf(order)).toEqual(before.totals)
        expect(order.refunds).toEqual([{ amount_paise: charged, started_on: today() }])
      })

      it("names each partial refund of an online order on its own line, the oldest first, and never as a discount", async () => {
        const meera = await signedIn()
        const { order_id, charged } = await placedPrepaid([{ piece }], KOLKATA, meera)
        const payment = await paymentOf(order_id)

        await operator(`/admin/payments/${payment}/refund`, { amount: 100 })
        await operator(`/admin/payments/${payment}/refund`, { amount: 50 })

        const order = OrderViewResponse.parse((await view(meera, order_id)).data)
        expect(sumsOf(order)).toMatchObject({ discount_paise: 0, total_paise: charged })
        expect(order.refunds).toEqual([
          { amount_paise: 10_000, started_on: today() },
          { amount_paise: 5_000, started_on: today() },
        ])
      })

      it("names the UPI refund the operator records for a delivered cash-on-delivery order, its total the cash paid", async () => {
        const meera = await signedIn()
        const orderId = await placedCod([{ piece }], KOLKATA, meera)
        const placed = OrderViewResponse.parse((await view(meera, orderId)).data)
        admin ??= await signInOperator(container, api)
        expect((await shipOrder(api, admin, orderId, { cod_confirmed: true })).status).toBe(200)
        const [shipment] = await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id: orderId })
        const { data: lines } = await api.get(`/admin/orders/${orderId}?fields=items.id`, {
          headers: admin,
        })
        const items = [{ id: lines.order.items[0].id, quantity: 1 }]
        const parcel = `/admin/orders/${orderId}/fulfillments/${shipment!.fulfillment_id}`
        await operator(`${parcel}/shipments`, { items, labels: [] })
        await operator(`${parcel}/mark-as-delivered`)
        // The courier's cash is captured on delivery, after Mark as delivered answers.
        const payment = await paymentOf(orderId)
        await capturedOnDelivery(container, orderId)

        // Runbook item 5: the operator pays ₹500 back by UPI, then records it with the UTR.
        await operator(`/admin/payments/${payment}/refund`, {
          amount: 500,
          note: "AXIS123456789012",
        })

        const order = OrderViewResponse.parse((await view(meera, orderId)).data)
        expect(order.stage).toBe("delivered")
        expect(sumsOf(order)).toEqual(placed.totals)
        expect(order.totals.total_paise).toBe(toPaise(1250) + placed.totals.delivery_paise)
        expect(order.refunds).toEqual([{ amount_paise: 50_000, started_on: today() }])
      })

      it("serves an issued invoice to its order's account alone", async () => {
        const orderId = ashaOrders[2]!
        expect((await view(asha, orderId, "/invoice")).status).toBe(404)
        await issueInvoiceWorkflow(container).run({ input: { order_id: orderId } })

        const own = await api.get(`/store/customers/me/orders/${orderId}/invoice`, {
          headers: { ...headers, ...asha },
          responseType: "arraybuffer",
        })

        expect(own.status).toBe(200)
        expect(Buffer.from(own.data).subarray(0, 5).toString()).toBe("%PDF-")
        expect((await view(ravi, orderId, "/invoice")).status).toBe(404)
        expect(OrderViewResponse.parse((await view(asha, orderId)).data).invoice).not.toBeNull()
      })
    })
  },
})
