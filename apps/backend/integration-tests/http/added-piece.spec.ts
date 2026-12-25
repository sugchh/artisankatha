import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// Another piece in an order (ADR 0208), on the booted backend: what Edit order takes in and what it
// refuses, by the piece's GST rate, and what the courier collects and the invoice says of it then.

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "added-piece",
  testSuite: ({ api, getContainer }) => {
    describe("another piece in an order", () => {
      let container: MedusaContainer
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let admin: Record<string, string>

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        const storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const regionId = regions[0]!.id
        const place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        const fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin, storefront, fixture, place })
      })

      afterEach(() => eventsHaveRun())

      /** An order's one invoice: its lines with their rate, the delivery's and its sums, in paise. */
      const invoiceOf = async (orderId: string) => {
        const [invoice, ...more] = await desk.invoicesOf(orderId)
        expect(more).toEqual([])
        return {
          supply: invoice!.supply_type,
          lines: (invoice!.lines ?? []).map(({ line_total_paise, rate_bp }) => [
            line_total_paise,
            rate_bp,
          ]),
          delivery: invoice!.shipping && [
            invoice!.shipping.line_total_paise,
            invoice!.shipping.rate_bp,
          ],
          totals: invoice!.totals,
        }
      }

      type Change = Readonly<{ quantity?: number; unit_price?: number }>
      /** Edit order opened on an order: what each of its presses answers. */
      const editOf = async (order_id: string) => {
        const edit = `/admin/order-edits/${order_id}`
        await operator.pressed("/admin/order-edits", { order_id })
        return {
          add: ({ variant_id }: CreatedPiece, more: Change = {}) =>
            operator.press(`${edit}/items`, { items: [{ variant_id, quantity: 1, ...more }] }),
          confirm: () => operator.press(`${edit}/confirm`),
        }
      }
      /** What a press answered: its status, and its words when it was refused. */
      const answerOf = ({ status, data }: { status: number; data: any }) => ({
        status,
        said: data.message,
      })
      /** The order as its open edit would leave it: what it comes to, and each line's pieces and price. */
      const ahead = async (orderId: string) => {
        const { data } = await api.get(`/admin/orders/${orderId}/preview`, { headers: admin })
        const items = data.order.items as { title: string; quantity: number; unit_price: number }[]
        return [data.order.total, ...items.map((item) => [item.quantity, item.unit_price])]
      }

      describe("whose GST rate is no higher than the order's delivery", () => {
        // ₹1,499 and ₹649 with ₹99 of delivery, all at 5%, each split by hand.
        const INVOICED = {
          lines: [
            [149_900, 500],
            [64_900, 500],
          ],
          delivery: [9_900, 500],
        }

        it("joins a cash order: the courier collects it, and the invoice is right to the paisa", async () => {
          const orderId = await desk.placedCod()

          await operator.edited(orderId, { add: await desk.piece({ price: 649, gst: "flat_5" }) })

          expect((await desk.pageOf(orderId)).totals.total_paise).toBe(224_700)
          await desk.shipped(orderId)
          expect(await desk.parcelsOf(orderId)).toEqual([expect.stringMatching(/COD 2247 NEW$/)])
          expect(await invoiceOf(orderId)).toEqual({
            ...INVOICED,
            supply: "intra_state",
            totals: {
              ...{ taxable_paise: 214_001, total_paise: 224_700 },
              ...{ cgst_paise: 5_349, sgst_paise: 5_350, igst_paise: 0 },
            },
          })
        })
      })

      describe("whose GST rate is higher than the order's delivery", () => {
        const HIGHER = {
          status: 400,
          said:
            "This piece is taxed at 18%, and the order's delivery at 5%. " +
            "Have the shopper order it on its own.",
        }

        it("is refused in words, and the edit stays as it was", async () => {
          const orderId = await desk.placedCod()
          const edit = await editOf(orderId)

          // A piece at 18% whatever it costs, and a saree past ₹2,625.
          const dear = await desk.piece({ price: 2999, gst: "apparel_threshold" })
          for (const piece of [await desk.piece({ price: 649, gst: "flat_18" }), dear]) {
            expect(answerOf(await edit.add(piece))).toEqual(HIGHER)
          }

          expect(await ahead(orderId)).toEqual([1598, [1, 1499]])
        })
      })
    })
  },
})
