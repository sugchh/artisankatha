import {
  AccountOrdersResponse,
  ERROR_CODES,
  OrderViewResponse,
  toPaise,
} from "@artisankatha/shared"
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
  testSuite: ({ api, getContainer, dbConnection }) => {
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
      /** What happens while a promotion runs for every bag that it matches, with no code. */
      const whileRunning = async <Answer>(
        code: string,
        method: Readonly<Record<string, unknown>>,
        run: () => Promise<Answer>
      ) => {
        const { status, data } = await promotion(code, method, { is_automatic: true })
        if (status !== 200) throw new Error(`Admin refused ${code}: ${data?.message}`)
        try {
          return await run()
        } finally {
          await api.delete(`/admin/promotions/${data.promotion.id}`, { headers: admin })
        }
      }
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
          const owner = await buyer()
          const lines = [{ piece: await piece(649) }]

          const order = await whileRunning("THIRDOFF", percentOffDelivery(33), () =>
            paidOnline(lines, owner)
          )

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
          const lines = [{ piece: await piece(649) }]

          await whileRunning("FREEWAY", percentOffDelivery(100), async () => {
            for (const press of [place.placedCod, place.placedPrepaid]) {
              const pressed = press(lines, KOLKATA, await buyer(), "ALLOFF") as Promise<unknown>
              expect(await pressed.catch(refusalOf)).toEqual({
                ...{ status: 422, code: "nothing_to_pay" },
                message: ERROR_CODES.nothing_to_pay.message,
              })
            }
          })
        })

        it("stays the shopper's who is paying as its last use goes to another, or as it ends", async () => {
          const code = "LASTONE"
          const { data } = await promotion(code, percentOffPieces(20))
          const budget = { type: "usage", limit: 1 }
          const campaign = { name: code, campaign_identifier: code, budget }
          const { campaign: made } = await operator.pressed("/admin/campaigns", campaign)
          const path = `/admin/promotions/${data.promotion.id}`
          await operator.pressed(path, { campaign_id: made.id })
          const pressed = async (with_code: string) => {
            const owner = await buyer()
            const lines = [{ piece: await piece(999) }]
            return { owner, ...(await place.pressedPay(lines, KOLKATA, owner, with_code)) }
          }
          const [first, second] = [await pressed(code), await pressed(code)]
          await promotion("ENDING", percentOffPieces(20))
          const third = await pressed("ENDING")
          const { data: ending } = await api.get("/admin/promotions?code=ENDING", {
            headers: admin,
          })
          const ended = { status: "inactive" }
          await operator.pressed(`/admin/promotions/${ending.promotions[0].id}`, ended)

          for (const { owner, pay } of [first, second, third]) {
            const { paid, confirmed } = await pay()
            // ₹999 less a fifth, and ₹99.
            expect(paid.amount).toBe(89_820)
            expect(confirmed.status).toBe("converted")
            expect((await pageOf(confirmed.order.id, owner)).totals.total_paise).toBe(89_820)
          }
          const { data: after } = await api.get(`/admin/campaigns/${made.id}`, { headers: admin })
          expect(after.campaign.budget).toMatchObject({ limit: 1, used: 1 })
        })
      })

      describe("once it is edited or comes back", () => {
        /** What the parts of an order's page add up to: its rows, and its lines with the delivery. */
        const sumsOf = ({ items, totals }: Awaited<ReturnType<typeof pageOf>>) => {
          const later = (totals.taken_out_paise ?? 0) - (totals.unpaid_paise ?? 0)
          const { subtotal_paise, discount_paise, delivery_paise } = totals
          return {
            rows: subtotal_paise - discount_paise + delivery_paise + later,
            lines: items.reduce((sum, item) => sum + item.total_paise, delivery_paise + later),
          }
        }

        it("gives back for a discounted piece what the shopper paid for it, and Admin shows that sum before the edit is confirmed", async () => {
          await promotion("EIGHTHOFF", percentOffPieces(12.5))
          const owner = await buyer()
          const lines = [{ piece: await piece(999), quantity: 3 }]
          const { order_id, charged } = await paidOnline(lines, owner, "EIGHTHOFF")
          expect(charged).toBe(262_238)

          const { data } = await api.get(`/admin/orders/${order_id}?fields=*items`, {
            headers: admin,
          })
          const edit = `/admin/order-edits/${order_id}`
          await operator.pressed("/admin/order-edits", { order_id })
          const { order_preview } = await operator.pressed(
            `${edit}/items/item/${data.order.items[0].id}`,
            { quantity: 1 }
          )
          // One of three at ₹874.125: two of them go back.
          expect(order_preview).toMatchObject({
            total: 874.125,
            summary: { pending_difference: -1748.25 },
          })
          await operator.pressed(`${edit}/request`)
          await operator.pressed(`${edit}/confirm`)
          expect((await operator.moneyOf(order_id)).outstanding).toBe(-1748.25)

          expect((await operator.refund(order_id, 1748.25)).status).toBe(200)
          expect(await shipped(order_id)).toBe(87_413)
          expect(await invoiceOf(order_id)).toBe(87_413)
          const page = await pageOf(order_id, owner)
          expect(page.items).toMatchObject([{ quantity: 1, total_paise: 87_413 }])
          expect(page.totals).toEqual({
            ...{ subtotal_paise: 99_900, discount_paise: 12_487, delivery_paise: 0 },
            ...{ taken_out_paise: 174_825, total_paise: 262_238 },
          })
          expect(sumsOf(page)).toEqual({ rows: 262_238, lines: 262_238 })
        })

        it("asks a cash order's courier for the discounted price of the pieces that stay", async () => {
          await promotion("TENTHOFF", percentOffPieces(10))
          const owner = await buyer()
          const lines = [{ piece: await piece(1200), quantity: 3 }]
          const orderId = await place.placedCod(lines, KOLKATA, owner, "TENTHOFF")

          await operator.edited(orderId, { quantity: 2 })

          expect(await shipped(orderId)).toBe(216_000)
          const page = await pageOf(orderId, owner)
          expect(page.totals).toEqual({
            ...{ subtotal_paise: 240_000, discount_paise: 24_000 },
            ...{ delivery_paise: 0, total_paise: 216_000 },
          })
          // One more costs what the others do.
          expect(sumsOf(page)).toEqual({ rows: 216_000, lines: 216_000 })
        })

        it("says what isn't paid yet of a piece added to an order paid online", async () => {
          const owner = await buyer()
          const lines = [{ piece: await piece(1600) }]
          const { order_id } = await paidOnline(lines, owner)

          await operator.edited(order_id, { quantity: 2 })

          expect((await pageOf(order_id, owner)).totals).toEqual({
            ...{ subtotal_paise: 320_000, discount_paise: 0, delivery_paise: 0 },
            ...{ unpaid_paise: 160_000, total_paise: 160_000 },
          })
        })

        it("gives three pieces back one at a time to the paisa, a credit note each, and the page still says what was bought", async () => {
          await promotion("HUNDRED", {
            ...{ type: "fixed", target_type: "order", allocation: "across", value: 100 },
          })
          const owner = await buyer()
          const lines = [{ piece: await piece(1499), quantity: 3 }]
          const { order_id } = await paidOnline(lines, owner, "HUNDRED")
          await shipped(order_id)
          const before = await pageOf(order_id, owner)
          expect(before.totals).toMatchObject({ total_paise: 439_700, discount_paise: 10_000 })

          for (const back of [1, 2, 3]) {
            await operator.returned(order_id, { goes: [1], locationId: fixture.warehouse_id })
            // As Medusa offers it: 1465.6666666666667, then what the first one's rounding left.
            const { outstanding } = await operator.moneyOf(order_id)
            const { status, data } = await operator.refund(order_id, -outstanding)
            expect({ back, status, message: data.message }).toEqual({ back, status: 200 })
          }

          const { recorded, outstanding } = await operator.moneyOf(order_id)
          expect(recorded).toEqual([
            ...["capture 4397", "refund -1465.67", "refund -1465.66", "refund -1465.67"],
          ])
          expect(outstanding).toBe(0)
          const notes = await container
            .resolve<InvoicingModuleService>(INVOICING_MODULE)
            .listTaxDocuments({ order_id, kind: "credit_note" })
          const credited = notes.map((note) => note.totals!.total_paise).sort()
          expect(credited).toEqual([146_566, 146_567, 146_567])
          const page = await pageOf(order_id, owner)
          expect({ items: page.items, totals: page.totals }).toEqual({
            ...{ items: before.items, totals: before.totals },
          })
          expect(page.refunds.map(({ amount_paise }) => amount_paise)).toEqual([
            ...[146_567, 146_566, 146_567],
          ])
          expect(sumsOf(page)).toEqual({ rows: 439_700, lines: 439_700 })
        })
      })

      it("lists an account's other orders beside one that can't be shown, and tells the operator which", async () => {
        const owner = await buyer()
        const placed = [
          await place.placedCod([{ piece: await piece(649) }], KOLKATA, owner),
          await place.placedCod([{ piece: await piece(649) }], KOLKATA, owner),
          await place.placedCod([{ piece: await piece(649) }], KOLKATA, owner),
        ] as const
        // One without an address, as a draft made in Admin leaves it, and one edited to no pieces.
        await dbConnection.raw(`update "order" set shipping_address_id = null where id = ?`, [
          placed[0],
        ])
        await operator.edited(placed[1], { quantity: 0 })
        const errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")

        const headers = { ...storefront, ...owner }
        const { status, data } = await api.get("/store/customers/me/orders", {
          ...{ headers, validateStatus: () => true },
        })

        const said = errors.mock.calls.map(([line]) => String(line))
        errors.mockRestore()
        expect(status).toBe(200)
        const page = AccountOrdersResponse.parse(data)
        const number = page.orders[0]!.order.display_id
        expect(page.orders.map(({ id }) => id)).toEqual([placed[2]])
        expect(page.unread).toEqual([
          { id: placed[1], display_id: number - 1 },
          { id: placed[0], display_id: number - 2 },
        ])
        for (const id of [placed[0], placed[1]]) {
          expect(said).toContainEqual(expect.stringContaining(`order_unreadable order_id=${id}`))
        }
      })
    })
  },
})
