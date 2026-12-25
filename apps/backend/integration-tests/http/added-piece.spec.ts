import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { updateOrderEditAddItemWorkflow } from "@medusajs/medusa/core-flows"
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
// refuses, by the piece's GST rate, and what the courier collects and the invoice says of it then. And
// what no other change of an order takes: a new piece, or another delivery.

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
      let warehouseId: string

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
        warehouseId = fixture.warehouse_id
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
          change: (actionId: string, more: Change) =>
            operator.press(`${edit}/items/${actionId}`, more),
          confirm: () => operator.press(`${edit}/confirm`),
        }
      }
      /** What a press answered: its status, and its words when it was refused. */
      const answerOf = ({ status, data }: { status: number; data: any }) => ({
        status,
        said: data.message,
      })
      /** The edit's action that added the piece, by which Admin's page changes it: the last one. */
      const actionOf = ({ data }: { data: any }): string =>
        data.order_preview.items.at(-1).actions[0].id
      /** The tax lines of the piece that the edit added, as Admin's page shows the order ahead. */
      const taxedAt = ({ data }: { data: any }): string[] =>
        data.order_preview.items.at(-1).tax_lines.map(({ code, rate }: any) => `${code} ${rate}`)
      /** Each line's tax in the order as it stands, or as its open edit would leave it. */
      const taxOf = async (orderId: string, how: "/preview" | "?fields=*items.tax_lines") => {
        const { data } = await api.get(`/admin/orders/${orderId}${how}`, { headers: admin })
        return data.order.items.flatMap(({ tax_lines }: any) =>
          tax_lines.map(({ code, rate }: any) => `${code} ${rate}`)
        )
      }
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

        it("joins an order paid online, whose parcel goes once the rest is marked as paid, with an invoice right to the paisa", async () => {
          const orderId = await desk.placedPrepaid({ pin: "400001" })

          await operator.edited(orderId, { add: await desk.piece({ price: 649, gst: "flat_5" }) })

          expect((await desk.pageOf(orderId)).totals.unpaid_paise).toBe(64_900)
          expect((await (await operator.markAsPaid(orderId))()).status).toBe(200)
          await desk.shipped(orderId)
          expect(await invoiceOf(orderId)).toEqual({
            ...INVOICED,
            supply: "inter_state",
            totals: {
              ...{ taxable_paise: 214_001, total_paise: 224_700 },
              ...{ cgst_paise: 0, sgst_paise: 0, igst_paise: 10_699 },
            },
          })
        })

        it("is invoiced at the rate of the price it has in the end, and the pieces beside it at theirs", async () => {
          // A saree of ₹2,999 is taxed at 18%, and one of ₹2,000 at 5%. Delivery is free from ₹1,500 on.
          const dear = await desk.piece({ price: 2999, gst: "apparel_threshold" })
          const orderId = await desk.placedPrepaid({ lines: [{ piece: dear }], pin: "400001" })
          const edit = await editOf(orderId)
          const added = await edit.add(dear)
          const cheaper = await edit.change(actionOf(added), { unit_price: 2000 })
          expect([added, cheaper].map(taxedAt)).toEqual([["IGST 18"], ["IGST 5"]])

          await edit.confirm()

          await (
            await operator.markAsPaid(orderId)
          )()
          await desk.shipped(orderId)
          expect(await invoiceOf(orderId)).toEqual({
            supply: "inter_state",
            ...{
              lines: [
                [299_900, 1800],
                [200_000, 500],
              ],
              delivery: null,
            },
            totals: {
              ...{ taxable_paise: 444_629, total_paise: 499_900 },
              ...{ cgst_paise: 0, sgst_paise: 0, igst_paise: 55_271 },
            },
          })
        })
      })

      it("is taxed for its last price at Confirm, whatever a backend that died or a Confirm that failed left", async () => {
        const dear = await desk.piece({ price: 2999, gst: "apparel_threshold" })
        const orderId = await desk.placedPrepaid({ lines: [{ piece: dear }], pin: "400001" })
        const edit = await editOf(orderId)
        const added = actionOf(await edit.add(dear))
        // Medusa's own write of the price, and nothing after it: the tax is still that of ₹2,999.
        await updateOrderEditAddItemWorkflow(container).run({
          input: { order_id: orderId, action_id: added, data: { unit_price: 2000 } },
        })
        const failing = jest
          .spyOn(container.resolve(Modules.ORDER), "confirmOrderChange")
          .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))

        expect((await edit.confirm()).status).toBe(500)
        failing.mockRestore()
        expect(await taxOf(orderId, "/preview")).toEqual(["IGST 18", "IGST 18"])

        expect((await edit.confirm()).status).toBe(200)
        expect(await taxOf(orderId, "?fields=*items.tax_lines")).toEqual(["IGST 18", "IGST 5"])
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

        it("is refused when a new price lifts it there, and the piece keeps the price it had", async () => {
          const orderId = await desk.placedCod()
          const edit = await editOf(orderId)
          const saree = await desk.piece({ price: 1000, gst: "apparel_threshold" })
          const added = actionOf(await edit.add(saree))

          expect(answerOf(await edit.change(added, { quantity: 2, unit_price: 2700 }))).toEqual(
            HIGHER
          )

          expect(await ahead(orderId)).toEqual([2598, [1, 1499], [1, 1000]])
          expect((await edit.change(added, { quantity: 2 })).status).toBe(200)
          expect(await ahead(orderId)).toEqual([3598, [1, 1499], [2, 1000]])
        })

        it("is refused as the edit is confirmed too, when it was open like that already", async () => {
          const orderId = await desk.placedPrepaid()
          const edit = await editOf(orderId)
          const saree = await desk.piece({ price: 1000, gst: "apparel_threshold" })
          const added = actionOf(await edit.add(saree))
          // What a backend leaves that died after Medusa's own write.
          const data = { unit_price: 2700 }
          await updateOrderEditAddItemWorkflow(container).run({
            input: { order_id: orderId, action_id: added, data },
          })

          expect(answerOf(await edit.confirm())).toEqual(HIGHER)

          expect((await operator.moneyOf(orderId)).total).toBe(1598)
          expect((await edit.change(added, { unit_price: 1200 })).status).toBe(200)
          expect((await edit.confirm()).status).toBe(200)
          expect((await operator.moneyOf(orderId)).total).toBe(2798)
        })
      })

      it("costs what the edit says with GST in it, and never less than nothing", async () => {
        const orderId = await desk.placedCod()
        const edit = await editOf(orderId)
        // One that the shop has no price for, so nothing of Medusa's says that a price includes GST.
        const piece = await desk.piece({ gst: "flat_5" })
        const variant = `/admin/products/${piece.product_id}/variants/${piece.variant_id}`
        await operator.pressed(variant, { prices: [] })

        const added = actionOf(await edit.add(piece, { unit_price: 1000 }))

        expect(await ahead(orderId)).toEqual([2598, [1, 1499], [1, 1000]])
        const REFUSED = { status: 400, said: "A piece can't cost less than ₹0. Nothing was saved." }
        expect(answerOf(await edit.add(piece, { unit_price: -1 }))).toEqual(REFUSED)
        expect(answerOf(await edit.change(added, { unit_price: -1 }))).toEqual(REFUSED)
        expect(await ahead(orderId)).toEqual([2598, [1, 1499], [1, 1000]])
      })

      it("is refused in words without a GST rate class, and nothing changes", async () => {
        const orderId = await desk.placedCod()
        const edit = await editOf(orderId)

        // A piece whose facts nobody has filled in.
        expect(answerOf(await edit.add(await desk.piece({ details: null })))).toEqual({
          status: 400,
          said:
            "This piece has no GST rate class, so the tax in its price can't be told. Pick one in " +
            "Listing details on the piece's page in Admin, then add it again.",
        })
        expect(await ahead(orderId)).toEqual([1598, [1, 1499]])
      })

      it("is refused in words once the address has moved to where GST is split another way", async () => {
        const orderId = await desk.placedPrepaid()
        await operator.pressed(`/admin/orders/${orderId}`, {
          shipping_address: { city: "Mumbai", province: "in-mh", postal_code: "400001" },
        })
        const edit = await editOf(orderId)

        expect(answerOf(await edit.add(await desk.piece()))).toEqual({
          status: 400,
          said:
            "This order was charged CGST and SGST, as a delivery inside West Bengal is, and its " +
            "address is in Maharashtra now, so a new piece would be taxed another way. Have the " +
            "shopper order it on its own.",
        })
        expect(await ahead(orderId)).toEqual([1598, [1, 1499]])
      })

      it("is refused in a cash order when it isn't sold with cash on delivery, and joins one paid online", async () => {
        const prepaidOnly = await desk.piece({ details: { cod_eligible: false } })
        const [cash, online] = [await desk.placedCod(), await desk.placedPrepaid()]

        expect(answerOf(await (await editOf(cash)).add(prepaidOnly))).toEqual({
          status: 400,
          said:
            "This piece isn't sold with cash on delivery. Have the shopper order it on its own " +
            "and pay online.",
        })
        expect(await ahead(cash)).toEqual([1598, [1, 1499]])
        expect((await (await editOf(online)).add(prepaidOnly)).status).toBe(200)
      })

      it("is refused in words on a claim and on an exchange, and nothing changes", async () => {
        const orderId = await desk.placedPrepaid()
        await desk.scanned((await desk.shipped(orderId)).awb, "DELIVERED")
        const { variant_id } = await desk.piece()

        for (const [path, body] of [
          ["/admin/claims", { type: "replace" }],
          ["/admin/exchanges", {}],
        ] as const) {
          const opened = await operator.pressed(path, { order_id: orderId, ...body })
          const made = `${path}/${(opened.claim ?? opened.exchange).id}`
          const items = [{ variant_id, quantity: 1 }]

          expect(answerOf(await operator.press(`${made}/outbound/items`, { items }))).toEqual({
            status: 400,
            said:
              "The store can't send a new piece on a claim or an exchange. Take the return, and " +
              "have the shopper order again.",
          })
          expect(await ahead(orderId)).toEqual([1598, [1, 1499]])
          await api.delete(`${made}/request`, { headers: admin })
        }
      })

      describe("another delivery", () => {
        const REFUSED = {
          status: 400,
          said:
            "Nothing was saved. The store charges delivery once, as the shopper orders, and can't add " +
            "another to an order. Leave it out, and go on.",
        }
        /** An order that arrived, and Medusa's body for another delivery of it. */
        const delivered = async () => {
          const orderId = await desk.placedPrepaid()
          await desk.scanned((await desk.shipped(orderId)).awb, "DELIVERED")
          const { data } = await container
            .resolve(ContainerRegistrationKeys.QUERY)
            .graph({ entity: "shipping_option", fields: ["id"] })
          return { orderId, delivery: { shipping_option_id: data[0]!.id } }
        }

        it("is refused in words on an edit, a claim and an exchange, there and back, and nothing changes", async () => {
          const { orderId, delivery } = await delivered()
          const answers: Record<string, unknown> = {}

          await operator.pressed("/admin/order-edits", { order_id: orderId })
          const edit = `/admin/order-edits/${orderId}`
          answers["edit"] = answerOf(await operator.press(`${edit}/shipping-method`, delivery))
          await api.delete(edit, { headers: admin })
          for (const [kind, body] of [
            ["claim", { type: "refund" }],
            ["exchange", {}],
          ] as const) {
            const path = `/admin/${kind}s`
            const opened = await operator.pressed(path, { order_id: orderId, ...body })
            for (const way of ["inbound", "outbound"]) {
              const pressed = `${path}/${opened[kind].id}/${way}/shipping-method`
              answers[`${kind} ${way}`] = answerOf(await operator.press(pressed, delivery))
            }
            expect(await ahead(orderId)).toEqual([1598, [1, 1499]])
            await api.delete(`${path}/${opened[kind].id}/request`, { headers: admin })
          }

          expect(answers).toEqual({
            edit: REFUSED,
            "claim inbound": REFUSED,
            "claim outbound": REFUSED,
            "exchange inbound": REFUSED,
            "exchange outbound": REFUSED,
          })
        })

        it("is refused in words on a return, which goes on without it", async () => {
          const { orderId, delivery } = await delivered()
          const { order } = (await api.get(`/admin/orders/${orderId}`, { headers: admin })).data
          const items = [{ id: order.items[0].id, quantity: 1 }]
          const body = { order_id: orderId, location_id: warehouseId }
          const made = `/admin/returns/${(await operator.pressed("/admin/returns", body)).return.id}`
          await operator.pressed(`${made}/request-items`, { items })

          expect(answerOf(await operator.press(`${made}/shipping-method`, delivery))).toEqual(
            REFUSED
          )

          await operator.pressed(`${made}/request`)
          await operator.pressed(`${made}/receive`)
          await operator.pressed(`${made}/receive-items`, { items })
          await operator.pressed(`${made}/receive/confirm`)
          // The delivery's ₹99 alone stays of the ₹1,598, and the piece's price is owed back.
          expect(await operator.moneyOf(orderId)).toMatchObject({ total: 99, outstanding: -1499 })
        })
      })
    })
  },
})
