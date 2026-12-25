import { setTimeout as sleep } from "node:timers/promises"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CatalogFixture } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { holdLock } from "../helpers/locks"
import { operatorOf } from "../helpers/operator"
import { orderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// Admin's Refund asks once whether a refund is meant (ADR 0198), on the booted backend: the first press
// that a rule has a doubt about sends nothing and says every doubt, and the next one for the same payment
// and amount goes when it carries a refund reason.

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "refund-meant",
  testSuite: ({ api, getContainer }) => {
    describe("a refund that may not be meant", () => {
      let container: MedusaContainer
      let fixture: CatalogFixture
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let headers: Record<string, string>

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        const storefront = { "x-publishable-api-key": String(publishableKey) }
        headers = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin: headers })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const regionId = regions[0]!.id
        const place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin: headers, storefront, fixture, place })
      })
      beforeEach(() => razorpay.reset())
      afterEach(() => eventsHaveRun())

      /** Two of a piece at ₹1,499, delivered, whose ₹2,998 were paid online or in cash. */
      async function delivered(way: "online" | "cash" = "online") {
        const bag = { lines: [{ piece: await desk.piece(), quantity: 2 }] }
        const id = await (way === "online" ? desk.placedPrepaid(bag) : desk.placedCod(bag))
        const { awb } = await desk.shipped(id)
        await desk.scanned(awb, "PICKED UP")
        await desk.scanned(awb, "DELIVERED")
        return id
      }
      /** So many of its pieces asked back and received. */
      const received = (orderId: string, ...goes: number[]) =>
        operator.returned(orderId, { goes, locationId: fixture.warehouse_id })
      /** So many of its pieces asked back alone, which then come in one or more parcels. */
      async function askedBack(orderId: string, quantity: number) {
        const { data } = await api.get(`/admin/orders/${orderId}?fields=items.id`, { headers })
        const items = (quantity: number) => ({ items: [{ id: data.order.items[0].id, quantity }] })
        const order = { order_id: orderId, location_id: fixture.warehouse_id }
        const { return: made } = await operator.pressed("/admin/returns", order)
        const path = `/admin/returns/${made.id}`
        await operator.pressed(`${path}/request-items`, items(quantity))
        await operator.pressed(`${path}/request`)
        return {
          async received(quantity: number) {
            await operator.pressed(`${path}/receive`)
            await operator.pressed(`${path}/receive-items`, items(quantity))
            await operator.pressed(`${path}/receive/confirm`)
          },
        }
      }
      /** What Admin says of a refund: its status, and its words when it is refused. */
      const refund = async (...press: Parameters<typeof operator.refund>) => {
        const { status, data } = await operator.refund(...press)
        return status === 200 ? { status } : { status, said: String(data.message) }
      }
      /** Refund pressed in a tab that is closed before the answer comes. */
      async function pressedAndClosed(orderId: string, amount: number) {
        const fields = "payment_collections.payments.id"
        const { data } = await api.get(`/admin/orders/${orderId}?fields=${fields}`, { headers })
        const { id } = data.order.payment_collections[0].payments[0]
        const release = await holdLock(container, `order-refunds:${orderId}`)
        const tab = new AbortController()
        const closed = api
          .post(`/admin/payments/${id}/refund`, { amount }, { headers, signal: tab.signal })
          .catch(() => "closed")
        await sleep(300)
        tab.abort()
        expect(await closed).toBe("closed")
        await release()
        // The press goes on by itself, to an answer that nobody reads.
        await sleep(1_500)
      }
      /** What Razorpay gave back of an order, in rupees. */
      const givenBack = (orderId: string) =>
        razorpay.refundsOf(desk.razorpayOrderOf(orderId)).map(({ amount }) => amount / 100)

      it("asks for a reason once nothing more is owed for the pieces that came back, and goes with one", async () => {
        const id = await delivered()
        await received(id, 1)
        expect(await refund(id, 1499)).toEqual({ status: 200 })

        const asked = {
          status: 400,
          said: "Nothing was sent. This order owes nothing more for the pieces that came back. If you mean to give more than that, such as the delivery, choose a refund reason and press Refund again.",
        }
        expect(await refund(id, 1499)).toEqual(asked)
        expect(await refund(id, 1499)).toEqual(asked)
        expect(givenBack(id)).toEqual([1499])

        expect(await refund(id, 1499, { reason: true })).toEqual({ status: 200 })
        expect(givenBack(id)).toEqual([1499, 1499])
      })

      it("is asked about once, though each press has a reason, and by its amount", async () => {
        const id = await delivered()
        await received(id, 1)
        await refund(id, 1499)
        const reason = true

        for (const amount of [300, 200]) {
          expect(await refund(id, amount, { reason })).toMatchObject({ status: 400 })
        }
        expect(givenBack(id)).toEqual([1499])
        expect(await refund(id, 300, { reason })).toEqual({ status: 200 })
        expect(givenBack(id)).toEqual([1499, 300])
      })

      it("is another one once a refund has gone, so it is asked about again", async () => {
        const id = await delivered()
        // More than is owed for the piece that is here, while the other is on its way.
        const back = await askedBack(id, 2)
        await back.received(1)
        const reason = true
        expect((await refund(id, 1500, { reason })).said).toContain("aren't back yet")
        expect(await refund(id, 1400)).toEqual({ status: 200 })

        expect((await refund(id, 1500, { reason })).said).toContain("aren't back yet")
        expect(await refund(id, 1500, { reason })).toEqual({ status: 200 })
        expect(givenBack(id)).toEqual([1400, 1500])
      })

      it("is asked about in each of two presses sent together, though both have a reason, and goes at a later one", async () => {
        const id = await delivered()
        await received(id, 1)
        await refund(id, 1499)
        const reason = true
        const asked = {
          status: 400,
          said: expect.stringMatching(/^Nothing was sent\. This order owes nothing more/),
        }

        const together = [refund(id, 1499, { reason }), refund(id, 1499, { reason })]
        expect(await Promise.all(together)).toEqual([asked, asked])
        expect(givenBack(id)).toEqual([1499])
        expect(await refund(id, 1499, { reason })).toEqual({ status: 200 })
        expect(givenBack(id)).toEqual([1499, 1499])
      })

      it("is asked about once more when the browser had gone before it could read the question", async () => {
        const id = await delivered()
        await received(id, 1)
        await refund(id, 1499)
        await pressedAndClosed(id, 1499)

        const reason = true
        expect((await refund(id, 1499, { reason })).said).toMatch(/^Nothing was sent\. /)
        expect(givenBack(id)).toEqual([1499])
        expect(await refund(id, 1499, { reason })).toEqual({ status: 200 })
      })

      it("is asked about on each payment of the order by itself", async () => {
        const id = await desk.placedPrepaid()
        await operator.edited(id, { quantity: 2 })
        expect((await (await operator.markAsPaid(id))()).status).toBe(200)
        const { awb } = await desk.shipped(id)
        await desk.scanned(awb, "PICKED UP")
        await desk.scanned(awb, "DELIVERED")
        await received(id, 1)
        expect(await refund(id, 1499)).toEqual({ status: 200 })
        expect(await refund(id, 50)).toMatchObject({ status: 400 })

        const byUpi = { provider: "pp_system_default", note: "AXIS123456789012", reason: true }
        expect((await refund(id, 50, byUpi)).said).toMatch(/^Nothing was written down\. /)
        expect(await refund(id, 50, byUpi)).toEqual({ status: 200 })
        expect(givenBack(id)).toEqual([1499])
      })

      it("in cash says that nothing was written down, and names a transfer's missing amount beside its other doubt, so that amount goes at the next press", async () => {
        const id = await delivered("cash")
        await received(id, 1)
        const note = "AXIS123456789012"
        expect(await refund(id, 1499, { note })).toEqual({ status: 200 })

        expect(await refund(id, 200, { note: "AXIS987654321098" })).toEqual({
          status: 400,
          said: "Nothing was written down. This order owes nothing more for the pieces that came back. If you mean to give more than that, such as the delivery, choose a refund reason and press Refund again.",
        })
        // The transfer had ₹99 for the shopper's trouble in it too.
        expect(await refund(id, 1598, { note })).toEqual({
          status: 400,
          said: "₹1,499 with the UTR AXIS123456789012 is on this order already, so nothing was written down now. Another transfer has a UTR of its own. If this one came to ₹1,598 in all, choose a refund reason and press Refund for the missing ₹99 alone. This order owes nothing more for the pieces that came back.",
        })
        expect((await operator.moneyOf(id)).recorded).toEqual(["capture 2998", "refund -1499"])

        expect(await refund(id, 99, { note, reason: true })).toEqual({ status: 200 })
        expect((await operator.moneyOf(id)).recorded).toEqual([
          ...["capture 2998", "refund -1499", "refund -99"],
        ])
      })

      it("in cash goes for a transfer's missing amount, though another transfer was written down since it was named", async () => {
        const id = await delivered("cash")
        const note = "AXIS123456789012"
        expect(await refund(id, 149, { note })).toEqual({ status: 200 })
        expect((await refund(id, 1499, { note })).said).toMatch(/for the missing ₹1,350 alone\.$/)
        expect(await refund(id, 100, { note: "AXIS987654321098" })).toEqual({ status: 200 })

        expect(await refund(id, 1350, { note, reason: true })).toEqual({ status: 200 })
        expect((await refund(id, 1350, { note, reason: true })).said).toMatch(
          /^The ₹1,350 you sent with the UTR AXIS123456789012 is on this order already/
        )
        expect((await operator.moneyOf(id)).recorded).toEqual([
          ...["capture 2998", "refund -149", "refund -100", "refund -1350"],
        ])
      })
    })
  },
})
