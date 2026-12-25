import { summaryRows } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { orderEditUpdateItemQuantityWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideLongestRun } from "../../src/lib/lease"
import { shiprocketClient } from "../../src/modules/shiprocket/client"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CatalogFixture } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, shipOrder } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { inbox } from "../helpers/ses"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// Where the rules of an order's money meet, on the booted backend: a refund's own (ADR 0191), what a
// parcel leaves for (ADR 0192) and the one amount of a discount, an edit or a return (ADR 0194). Each
// has cases of its own. These hold two or three of them to one order at a time.

/** The fake Shiprocket fails the first AWB request of every shipment to this PIN code. */
const PUNE = "411001"

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "money-together",
  testSuite: ({ api, getContainer }) => {
    describe("an order's money", () => {
      let container: MedusaContainer
      let admin: Record<string, string>
      let fixture: CatalogFixture
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let codes = 0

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
        fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin, storefront, fixture, place })
      })

      beforeEach(() => razorpay.reset())
      afterEach(() => eventsHaveRun())

      /** A promotion's code, as Admin saves it. */
      const promotion = async (application_method: object) => {
        codes += 1
        const code = `TOGETHER${codes}`
        await operator.pressed("/admin/promotions", {
          ...{ code, type: "standard", status: "active", is_automatic: false },
          is_tax_inclusive: true,
          application_method: { currency_code: "inr", ...application_method },
        })
        return code
      }
      const eighthOff = () =>
        promotion({
          ...{ type: "percentage", target_type: "items", allocation: "each" },
          ...{ max_quantity: 1000, value: 12.5 },
        })

      /** The refunds that Razorpay holds of an order and didn't fail, in rupees. */
      const givenBack = (orderId: string) =>
        razorpay
          .refundsOf(desk.razorpayOrderOf(orderId))
          .filter(({ status }) => status !== "failed")
          .map(({ amount }) => amount / 100)
      /** The bank fails the order's newest refund, days after Razorpay took it. */
      const bankFails = (orderId: string) => {
        razorpay.refundsOf(desk.razorpayOrderOf(orderId)).at(-1)!.status = "failed"
      }
      const paymentOf = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.id", "payment_collections.payments.data"],
          filters: { id: orderId },
        })
        return data[0]!.payment_collections![0]!.payments![0]!
      }
      /** The operator gives money back in Razorpay's dashboard. */
      const dashboardGivesBack = async (orderId: string, rupees: number) => {
        const { data } = await paymentOf(orderId)
        razorpay.made(String(data!.razorpay_payment_id), rupees * 100)
      }
      /** What Admin says of a refund: its status, and its words when it is refused. */
      const refund = async (...press: Parameters<typeof operator.refund>) => {
        const { status, data } = await operator.refund(...press)
        return status === 200 ? { status } : { status, said: String(data.message) }
      }

      describe("that goes back in parts of a discounted order", () => {
        it("goes once when the bank failed a part and the operator presses it again, though the other part is a paisa less", async () => {
          const piece = await desk.piece({ price: 999 })
          const code = await eighthOff()
          const orderId = await desk.placedPrepaid({ lines: [{ piece, quantity: 2 }], code })
          await desk.shipped(orderId)
          await operator.returned(orderId, { goes: [1], locationId: fixture.warehouse_id })
          // Half of ₹1,748.25. The other half that is left of the payment is ₹874.12.
          expect(await refund(orderId, 874.125)).toEqual({ status: 200 })
          expect(givenBack(orderId)).toEqual([874.13])

          bankFails(orderId)
          expect(await refund(orderId, 874.13)).toEqual({
            status: 400,
            said: "Razorpay had failed the ₹874.13 refund that the order shows already, so this press sent that one again, and no other. The store asks for a refund reason before it sends another ₹874.13.",
          })
          expect(givenBack(orderId)).toEqual([874.13])
          expect((await operator.moneyOf(orderId)).recorded).toEqual([
            ...["capture 1748.25", "refund -874.13"],
          ])
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 1748.25 razorpay",
            "credit_note issued 874.13 return",
          ])
        })

        it("in cash is written down once when the same transfer is pressed twice, though the other part is a paisa less", async () => {
          const piece = await desk.piece({ price: 999 })
          const code = await eighthOff()
          const orderId = await desk.placedCod({ lines: [{ piece, quantity: 2 }], code })
          const { awb } = await desk.shipped(orderId)
          await desk.scanned(awb, "PICKED UP")
          await desk.scanned(awb, "DELIVERED")
          await operator.returned(orderId, { goes: [1], locationId: fixture.warehouse_id })
          const note = "AXIS123456789012"
          expect(await refund(orderId, 874.125, { note })).toEqual({ status: 200 })
          expect(await refund(orderId, 874.125, { note })).toEqual({
            status: 400,
            said: "The ₹874.13 you sent with the UTR AXIS123456789012 is on this order already, so nothing was written down now. Another transfer has a UTR of its own.",
          })
          expect((await operator.moneyOf(orderId)).recorded).toEqual([
            ...["capture 1748.25", "refund -874.13"],
          ])
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 1748.25 cod",
            "credit_note issued 874.13 return",
          ])
        })

        it("is owed to the paisa for the piece that is here, while another is asked back", async () => {
          const code = await promotion({
            ...{ type: "fixed", target_type: "order", allocation: "across", value: 100 },
          })
          const piece = await desk.piece()
          const orderId = await desk.placedPrepaid({ lines: [{ piece, quantity: 3 }], code })
          await desk.shipped(orderId)
          const { data } = await api.get(`/admin/orders/${orderId}?fields=items.id`, {
            headers: admin,
          })
          const id = data.order.items[0].id
          const { return: asked } = await operator.pressed("/admin/returns", {
            ...{ order_id: orderId, location_id: fixture.warehouse_id },
          })
          const path = `/admin/returns/${asked.id}`
          const oneIsHere = async () => {
            await operator.pressed(`${path}/receive`)
            await operator.pressed(`${path}/receive-items`, { items: [{ id, quantity: 1 }] })
            await operator.pressed(`${path}/receive/confirm`)
          }
          await operator.pressed(`${path}/request-items`, { items: [{ id, quantity: 2 }] })
          await operator.pressed(`${path}/request`)
          await oneIsHere()

          expect(await refund(orderId, 2931.33)).toEqual({
            status: 400,
            said: "Nothing was sent. Admin offers ₹2,931.33, and ₹1,465.67 of that is for pieces that aren't back yet: refund ₹1,465.67 now, and the rest once you have received them. If you mean to give the money before that, choose a refund reason and press Refund again.",
          })
          // A third of ₹4,397, as its own page of the return says it.
          expect(await refund(orderId, 4397 / 3)).toEqual({ status: 200 })
          await oneIsHere()
          expect(await refund(orderId, -(await operator.moneyOf(orderId)).outstanding)).toEqual({
            status: 200,
          })
          expect(givenBack(orderId)).toEqual([1465.67, 1465.66])
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 4397 razorpay",
            "credit_note issued 1465.67 return",
            "credit_note issued 1465.66 return",
          ])
        })

        it("is the whole price of the second piece that comes back, once the first one's refund took in what had gone back before", async () => {
          const piece = await desk.piece({ price: 1000 })
          const orderId = await desk.placedPrepaid({ lines: [{ piece, quantity: 3 }] })
          await desk.shipped(orderId)
          expect(await refund(orderId, 200)).toEqual({ status: 200 })
          await operator.returned(orderId, { goes: [1], locationId: fixture.warehouse_id })
          expect((await refund(orderId, 1000)).said).toContain("refund ₹800.")
          expect(await refund(orderId, 800)).toEqual({ status: 200 })
          expect((await operator.moneyOf(orderId)).outstanding).toBe(0)

          await operator.returned(orderId, { goes: [1], locationId: fixture.warehouse_id })
          expect(await refund(orderId, 1000)).toEqual({ status: 200 })
          expect(givenBack(orderId)).toEqual([200, 800, 1000])
          expect(await operator.moneyOf(orderId)).toMatchObject({ total: 1000, outstanding: 0 })
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 3000 razorpay",
            ...["credit_note issued 200 refund", "credit_note issued 800 return"],
            "credit_note issued 1000 return",
          ])
        })

        it("is the price of the pieces that an edit took out after a first press had stopped, and the parcel then leaves with one invoice for the rest", async () => {
          const piece = await desk.piece({ price: 999 })
          const lines = [{ piece, quantity: 3 }]
          const orderId = await desk.placedPrepaid({ lines, pin: PUNE, code: await eighthOff() })
          expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)

          await operator.edited(orderId, { quantity: 1 })
          const { outstanding } = await operator.moneyOf(orderId)
          expect(await refund(orderId, -outstanding)).toEqual({ status: 200 })
          expect(givenBack(orderId)).toEqual([1748.25])

          // The parcel that is booked anew meets the same courier once, and Resume goes on with it.
          expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          const { reference } = await desk.shipped(orderId)
          expect(await desk.parcelsOf(orderId)).toEqual([
            expect.stringMatching(/ Prepaid 2622\.38 CANCELED$/),
            `${reference} Prepaid 874.13 NEW`,
          ])
          expect(await desk.documentsOf(orderId)).toEqual([
            ...["invoice cancelled 2622.38 razorpay", "invoice issued 874.13 razorpay"],
          ])
          expect((await desk.pageOf(orderId)).totals).toMatchObject({
            ...{ total_paise: 262_238, taken_out_paise: 174_825 },
          })
        })
      })

      it("takes the shopper's transfer for what an edit adds, though the order's total has a fraction of a paisa, also beside a refund", async () => {
        const code = await eighthOff()
        for (const [bought, edited, given] of [
          [1, 2, 0],
          [2, 3, 0],
          [2, 3, 100],
          [1, 4, 33.33],
        ] as const) {
          const piece = await desk.piece({ price: 999 })
          const orderId = await desk.placedPrepaid({ lines: [{ piece, quantity: bought }], code })
          if (given > 0) expect(await refund(orderId, given)).toEqual({ status: 200 })
          await operator.edited(orderId, { quantity: edited })
          const before = await operator.moneyOf(orderId)
          expect(before.outstanding).toBeCloseTo((edited - bought) * 874.125, 1)

          const paid = await (await operator.markAsPaid(orderId))()

          expect({ bought, edited, given, paid: paid.status, said: paid.data.message }).toEqual({
            ...{ bought, edited, given, paid: 200, said: undefined },
          })
          const { outstanding } = await operator.moneyOf(orderId)
          expect(Math.abs(outstanding)).toBeLessThan(0.01)
          expect((await desk.ship(orderId)).status).toBe(200)
        }
      })

      it("is free to go back once an edit was refused as it was confirmed, and not while that edit is open", async () => {
        const piece = await desk.piece({ price: 2999, gst: "apparel_threshold" })
        const code = await promotion({
          ...{ type: "fixed", target_type: "order", allocation: "across", value: 400 },
        })
        const orderId = await desk.placedPrepaid({ lines: [{ piece }], code })
        const { data } = await api.get(`/admin/orders/${orderId}?fields=items.id`, {
          headers: admin,
        })
        const edit = `/admin/order-edits/${orderId}`
        await operator.pressed("/admin/order-edits", { order_id: orderId })
        // What a backend from before the rule left open: at three pieces each is taxed at 18%.
        await orderEditUpdateItemQuantityWorkflow(container).run({
          input: { order_id: orderId, items: [{ id: data.order.items[0].id, quantity: 3 }] },
        })
        expect((await operator.press(`${edit}/confirm`)).data.message).toContain("taxed at 18%")

        // Not that the order's refunds are in other hands: the refusal gave their lock back.
        expect((await refund(orderId, 500)).said).toMatch(/^This order has an edit/)
        expect((await desk.ship(orderId)).message).toMatch(/that isn't finished/)
        await api.delete(edit, { headers: admin })
        expect(await refund(orderId, 500)).toEqual({ status: 200 })
        const { reference } = await desk.shipped(orderId)
        expect(await desk.parcelsOf(orderId)).toEqual([`${reference} Prepaid 2099 NEW`])
      })

      describe("that went back in Razorpay's dashboard beside a refund that failed", () => {
        it("stops the parcel, is written on the order once, and isn't sent again by a Refund of the same amount", async () => {
          const orderId = await desk.placedPrepaid()
          expect(await refund(orderId, 500)).toEqual({ status: 200 })
          bankFails(orderId)
          await dashboardGivesBack(orderId, 300)

          expect(await desk.ship(orderId)).toEqual({
            status: 400,
            message: expect.stringMatching(
              /^Razorpay has given back ₹300 of order #\d+ that the store didn't know of, so nothing was booked\. The order shows it now\. If the parcel should still go, press Create shipment again\.$/
            ),
          })
          // The failed one is sent again: ₹300 is none of it.
          expect(givenBack(orderId)).toEqual([300, 500])
          expect((await operator.moneyOf(orderId)).recorded).toEqual([
            ...["capture 1598", "refund -500", "refund -300"],
          ])
          expect(await refund(orderId, 300)).toEqual({
            status: 400,
            said: "Nothing was sent now. Razorpay already held a refund of ₹300 and one of ₹500 that the store didn't know of, and the order shows it now. The store asks for a refund reason before it sends another ₹300. The ₹500 is what Razorpay had failed before, and no new refund.",
          })

          const { reference } = await desk.shipped(orderId)
          expect(await desk.parcelsOf(orderId)).toEqual([`${reference} Prepaid 798 NEW`])
          expect(givenBack(orderId)).toEqual([300, 500])
          expect(await desk.documentsOf(orderId)).toEqual(["invoice issued 798 razorpay"])
        })

        it("of more than the failed one stops the parcel once: it is written on the order, and whether the failed one is still to go is the operator's to say", async () => {
          const orderId = await desk.placedPrepaid()
          expect(await refund(orderId, 500)).toEqual({ status: 200 })
          bankFails(orderId)
          await dashboardGivesBack(orderId, 700)
          expect((await desk.ship(orderId)).message).toMatch(
            /^Razorpay has given back ₹700 of order #\d+ that the store didn't know of, so nothing was booked\. Something of this order's refunds couldn't be finished just now, and Sentry says what\. Try again in a few minutes\.$/
          )
          expect((await operator.moneyOf(orderId)).recorded).toEqual([
            ...["capture 1598", "refund -500", "refund -700"],
          ])
          const { reference } = await desk.shipped(orderId)
          expect(await desk.parcelsOf(orderId)).toEqual([`${reference} Prepaid 398 NEW`])
          expect(givenBack(orderId)).toEqual([700])
        })

        it("in its place stops nothing: the store knows of it", async () => {
          const orderId = await desk.placedPrepaid()
          await refund(orderId, 500)
          bankFails(orderId)
          await dashboardGivesBack(orderId, 500)
          const { reference } = await desk.shipped(orderId)
          expect(await desk.parcelsOf(orderId)).toEqual([`${reference} Prepaid 1098 NEW`])
          expect(givenBack(orderId)).toEqual([500])
        })
      })

      it("adds up on the page and in the email when the order was edited, refunded in part and marked as paid in part, and is then cancelled", async () => {
        const piece = await desk.piece()
        const orderId = await desk.placedPrepaid({ lines: [{ piece, quantity: 2 }] })
        await operator.edited(orderId, { quantity: 3 })
        expect((await (await operator.markAsPaid(orderId))()).status).toBe(200)
        expect(await refund(orderId, 500)).toEqual({ status: 200 })
        await operator.edited(orderId, { quantity: 2 })
        expect(await operator.press(`/admin/orders/${orderId}/cancel`)).toMatchObject({
          status: 200,
        })

        // ₹2,998 online and ₹1,499 by UPI, for the two pieces and the one that was taken out.
        expect(givenBack(orderId)).toEqual([500, 2498])
        const page = await desk.pageOf(orderId)
        expect(page.totals.total_paise).toBe(449_700)
        expect(summaryRows(page.totals)).toEqual([
          { label: "Subtotal", amount: "₹2,998" },
          { label: "Delivery", amount: "Free" },
          { label: "Pieces taken out", amount: "₹1,499" },
        ])
        expect(page.refunds.map(({ amount_paise }) => amount_paise)).toEqual([50_000, 249_800])
        expect(page).toMatchObject({ refund_by_upi_paise: 149_900 })
        expect(page).not.toHaveProperty("refund_owed_paise")
        const [told] = (await inbox(page.email)).filter(({ subject }) => /cancel/.test(subject))
        expect(String(told?.text).replace(/\s+/g, " ")).toContain(
          "We've started a refund of ₹2,998 back to the account you paid from. We'll send the other ₹1,499 to you by UPI."
        )
      })

      it("is free to go back once a Create shipment that never ended was given up, which makes no parcel of it when its answer comes after all", async () => {
        const courier = shiprocketClient()
        const label = courier.generateLabel.bind(courier)
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const graph = query.graph.bind(query) as (...asked: unknown[]) => Promise<never>
        for (const silent of ["courier", "database"] as const) {
          const orderId = await desk.placedPrepaid()
          let comeBack: () => void = () => {}
          const back = new Promise<void>((done) => (comeBack = done))
          let booked = false
          const labels = jest.spyOn(courier, "generateLabel").mockImplementationOnce(async (id) => {
            const made = await label(id)
            if (silent === "courier") await back
            booked = true
            return made
          })
          // The last read before Medusa's fulfilment, of what the order has open.
          const reads = jest.spyOn(query, "graph").mockImplementation((async (...asked) => {
            const isLast = booked && (asked[0] as { entity: string }).entity === "order_change"
            if (isLast && silent === "database") {
              booked = false
              await back
            }
            return graph(...asked)
          }) as typeof query.graph)
          // The press that waits has events of its own that wait with it, so nobody waits for those yet.
          const restore = overrideLongestRun(3_000)
          const given = await shipOrder(api, admin, orderId).finally(restore)
          expect(given).toMatchObject({
            status: 400,
            data: {
              message:
                "The database or a service stopped answering in the middle of this, so it was given up. Reload the order, and press again if its parcel isn't booked: the store finds what the courier has of it already.",
            },
          })
          const path = `/admin/payments/${(await paymentOf(orderId)).id}/refund`
          expect((await api.post(path, { amount: 1598 }, { headers: admin })).status).toBe(200)
          comeBack()
          await new Promise((resolve) => setTimeout(resolve, 2_000))
          labels.mockRestore()
          reads.mockRestore()
          const [row] = await desk.shipmentsOf(orderId)
          expect(row).toMatchObject({ awb: expect.any(String), fulfillment_id: null })
          expect((await desk.ship(orderId)).message).toMatch(/^Order #\d+ was refunded/)
          expect(givenBack(orderId)).toEqual([1598])
        }
      })

      describe("is never written on by an edit in another tab", () => {
        /**
         * Edit order opened in another tab as something is under way, which it must wait for: what the
         * other then answers, and how the parcel stood once the edit had opened.
         */
        const openedMeanwhile = async <Answer>(orderId: string, begin: () => Promise<Answer>) => {
          const body = { order_id: orderId }
          const edit = api
            .post("/admin/order-edits", body, { headers: admin, validateStatus: () => true })
            .then(async ({ status }: { status: number }) => {
              return { status, parcel: (await desk.shipmentsOf(orderId))[0] }
            })
          await new Promise((resolve) => setTimeout(resolve, 1_500))
          return { answer: await begin(), edit }
        }
        type Edit = Awaited<ReturnType<typeof openedMeanwhile>>["edit"]

        it("while the courier is being booked: it opens once the parcel is", async () => {
          const orderId = await desk.placedPrepaid()
          const courier = shiprocketClient()
          const label = courier.generateLabel.bind(courier)
          let edit: Edit | undefined
          const meanwhile = jest
            .spyOn(courier, "generateLabel")
            .mockImplementationOnce(async (id) => {
              const opened = await openedMeanwhile(orderId, () => label(id))
              edit = opened.edit
              return opened.answer
            })
          const { reference, fulfilment } = await desk.shipped(orderId)
          meanwhile.mockRestore()
          expect(await edit).toMatchObject({
            ...{ status: 200, parcel: { fulfillment_id: fulfilment } },
          })
          expect(await desk.parcelsOf(orderId)).toEqual([`${reference} Prepaid 1598 NEW`])
        })

        it("while the courier's scan is being written: it opens once that is, and the scan needs no second try", async () => {
          const orderId = await desk.placedCod()
          const { awb } = await desk.shipped(orderId)
          const orders = container.resolve(Modules.ORDER)
          const register = orders.registerShipment.bind(orders)
          let edit: Edit | undefined
          const meanwhile = jest
            .spyOn(orders, "registerShipment")
            .mockImplementationOnce(async (...asked) => {
              const opened = await openedMeanwhile(orderId, () => register(...asked))
              edit = opened.edit
            })
          await desk.scanned(awb, "PICKED UP")
          meanwhile.mockRestore()
          const [row] = await desk.shipmentsOf(orderId)
          expect(row).toMatchObject({ scans_waiting: null, last_status_label: "PICKED UP" })
          expect(await edit).toMatchObject({
            ...{ status: 200, parcel: { last_status_label: "PICKED UP" } },
          })
          expect((await desk.pageOf(orderId)).stage).toBe("shipped")
        })

        it("nor cancelled while one is being confirmed: Cancel order waits, and none of the pieces stays reserved", async () => {
          const orderId = await desk.placedPrepaid()
          const inventory = container.resolve(Modules.INVENTORY)
          const reserve = inventory.createReservationItems.bind(inventory)
          let cancelled: ReturnType<typeof operator.press> | undefined
          const meanwhile = jest
            .spyOn(inventory, "createReservationItems")
            .mockImplementationOnce((async (...asked: Parameters<typeof reserve>) => {
              cancelled = operator.press(`/admin/orders/${orderId}/cancel`)
              await new Promise((resolve) => setTimeout(resolve, 1_500))
              return reserve(...asked)
            }) as typeof reserve)
          await operator.edited(orderId, { quantity: 2 })
          meanwhile.mockRestore()
          expect((await cancelled)!.status).toBe(200)
          const { data } = await api.get(`/admin/orders/${orderId}?fields=status,items.id`, {
            headers: admin,
          })
          expect(data.order.status).toBe("canceled")
          expect(givenBack(orderId)).toEqual([1598])
          const line_item_id = data.order.items.map(({ id }: { id: string }) => id)
          expect(await inventory.listReservationItems({ line_item_id })).toEqual([])
        })
      })
    })
  },
})
