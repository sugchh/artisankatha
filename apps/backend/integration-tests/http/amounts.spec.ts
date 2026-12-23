import { ERROR_CODES, OrderViewResponse, toPaise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CatalogFixture } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { readCourierOrder, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(300_000)

// One amount, worked out once (ADR 0173), on the booted backend: what a discount leaves of an order is
// the same at the checkout, at Razorpay, on the order's page, on its invoice and with the courier, and
// so is what an edit or a refund leaves of it. A discount is the operator's, made in Admin.

const KOLKATA = "700029"

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "amounts",
  testSuite: ({ api, getContainer }) => {
    describe("the amount of an order", () => {
      let container: MedusaContainer
      let admin: Record<string, string>
      let storefront: Record<string, string>
      let fixture: CatalogFixture
      let place: OrderPlacer
      let operator: ReturnType<typeof operatorOf>
      let pieces = 0

      const piece = async (price: number, gst_rate_class: "flat_3" | "flat_5" = "flat_5") => {
        pieces += 1
        return createPiece(container, fixture, {
          handle: `amount-piece-${pieces}`,
          title: `Kantha stole ${pieces}`,
          sku: `KANTHA-AMT-${String(pieces).padStart(3, "0")}`,
          price,
          stocked: 10,
          details: { gst_rate_class },
        })
      }

      /** A promotion as Admin saves it, which every shopper with the code gets. */
      const promotion = async (
        code: string,
        application_method: Readonly<Record<string, unknown>>,
        over: Readonly<Record<string, unknown>> = {}
      ) =>
        operator.press("/admin/promotions", {
          ...{ code, type: "standard", status: "active", is_automatic: false },
          is_tax_inclusive: true,
          application_method: { currency_code: "inr", ...application_method },
          ...over,
        })
      const percentOffPieces = (value: number) => ({
        ...{ type: "percentage", target_type: "items", allocation: "each" },
        ...{ max_quantity: 1000, value },
      })
      const percentOffDelivery = (value: number) => ({
        ...{ type: "percentage", target_type: "shipping_methods", allocation: "across", value },
      })

      const buyer = () => accountHolder(api, storefront)

      /** A refused request as its status, its code and its words: the client's own error is a circle. */
      const refusalOf = ({ response }: { response?: { status: number; data: any } }) => ({
        ...{ status: response?.status, code: response?.data?.code },
        message: response?.data?.message,
      })
      /** An order paid online, or the refusal of its press as an error that says it. */
      const paidOnline = (
        lines: Parameters<OrderPlacer["placedPrepaid"]>[0],
        owner: Record<string, string>,
        code?: string
      ) =>
        place.placedPrepaid(lines, KOLKATA, owner, code).catch((error) => {
          throw error.response ? new Error(JSON.stringify(refusalOf(error))) : error
        })

      /** The order's page, as its own shopper reads it. */
      const pageOf = async (orderId: string, owner: Record<string, string>) => {
        const headers = { ...storefront, ...owner }
        const { data } = await api.get(`/store/customers/me/orders/${orderId}`, { headers })
        return OrderViewResponse.parse(data)
      }

      const invoiceOf = async (orderId: string) => {
        const service = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
        const [row] = await service.listTaxDocuments({ order_id: orderId, kind: "invoice" })
        return row?.totals?.total_paise
      }

      const shipped = async (orderId: string) => {
        const { status, data } = await shipOrder(api, admin, orderId, { cod_confirmed: true })
        if (status !== 200) throw new Error(`Create shipment answered ${status}: ${data?.message}`)
        await eventsHaveRun()
        const [row] = await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id: orderId })
        const order = await readCourierOrder(row!.sr_order_id!)
        return toPaise((Number(order.sub_total) + Number(order.shipping_charges)).toFixed(2))
      }

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        place = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        fixture = await catalogFixture(container)
      })

      beforeEach(() => razorpay.reset())

      describe("with a discount", () => {
        it("is one amount everywhere when a percentage leaves half a paisa", async () => {
          await promotion("EIGHTH", percentOffPieces(12.5))
          const owner = await buyer()
          const lines = [{ piece: await piece(1199, "flat_3") }]

          // ₹1,199 less 12.5% is ₹1,049.125, and ₹99 for the delivery.
          const order = await paidOnline(lines, owner, "EIGHTH")

          expect(order).toMatchObject({ shown: 114_813, held: 114_813, charged: 114_813 })
          expect(await shipped(order.order_id)).toBe(114_813)
          expect(await invoiceOf(order.order_id)).toBe(114_813)
          expect((await pageOf(order.order_id, owner)).totals).toEqual({
            ...{ subtotal_paise: 119_900, discount_paise: 14_987 },
            ...{ delivery_paise: 9_900, total_paise: 114_813 },
          })
        })

        it("is one amount everywhere with a part of the delivery off", async () => {
          await promotion("THIRDOFF", percentOffDelivery(33))
          const owner = await buyer()

          const order = await paidOnline([{ piece: await piece(649) }], owner, "THIRDOFF")

          // ₹649, and ₹66.33 of the ₹99.
          expect(order).toMatchObject({ shown: 71_533, held: 71_533, charged: 71_533 })
          expect(await shipped(order.order_id)).toBe(71_533)
          expect(await invoiceOf(order.order_id)).toBe(71_533)
          expect((await pageOf(order.order_id, owner)).totals).toEqual({
            ...{ subtotal_paise: 64_900, discount_paise: 0 },
            ...{ delivery_paise: 6_633, total_paise: 71_533 },
          })
        })

        it("is refused in Admin when it takes a fixed amount off the delivery, which Medusa takes off before GST", async () => {
          const fixed = { ...percentOffDelivery(50), type: "fixed" }

          expect(await promotion("FIFTYOFF", fixed)).toMatchObject({
            status: 400,
            data: {
              message:
                "Promotion FIFTYOFF takes a fixed amount off the delivery. Medusa takes that off before GST, so the shopper would get more off than it says: use Percentage instead, where 100 is free delivery (Admin, Promotions)",
            },
          })

          const { data } = await api.get("/admin/promotions?code=FIFTYOFF", { headers: admin })
          expect(data.promotions).toEqual([])
        })

        it("starts no payment when nothing is left to pay, and says so", async () => {
          await promotion("ALLOFF", percentOffPieces(100))
          await promotion("FREEWAY", percentOffDelivery(100), { is_automatic: true })
          const lines = [{ piece: await piece(649) }]
          for (const press of [place.placedCod, place.placedPrepaid]) {
            const pressed = press(lines, KOLKATA, await buyer(), "ALLOFF") as Promise<unknown>
            expect(await pressed.catch(refusalOf)).toEqual({
              ...{ status: 422, code: "nothing_to_pay" },
              message: ERROR_CODES.nothing_to_pay.message,
            })
          }
        })
      })
    })
  },
})
