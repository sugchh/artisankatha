import { setTimeout as sleep } from "node:timers/promises"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { redisClient } from "../../src/lib/redis"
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
      let restoreClock: () => void = () => {}
      let offset = 0

      beforeAll(async () => {
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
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
      beforeEach(() => {
        offset = 0
        razorpay.reset()
      })
      afterEach(async () => {
        await eventsHaveRun()
        // A case that fails halfway leaves its faults behind.
        jest.restoreAllMocks()
      })
      afterAll(() => restoreClock())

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
      /** What Razorpay gave back of an order, in rupees, a refund that its bank failed left out. */
      const givenBack = (orderId: string) =>
        razorpay
          .refundsOf(desk.razorpayOrderOf(orderId))
          .filter(({ status }) => status !== "failed")
          .map(({ amount }) => amount / 100)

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

      describe("once an answer in words said that a refund of its amount went", () => {
        const reason = true
        const newest = (orderId: string) =>
          razorpay.refundsOf(desk.razorpayOrderOf(orderId)).at(-1)!
        /** The bank fails the order's newest refund, and the press for its amount sends that one again. */
        async function sentAgain(orderId: string, amount: number) {
          newest(orderId).status = "failed"
          expect((await refund(orderId, amount)).said).toMatch(/so this press sent that one again/)
          atFivePastEight(orderId)
        }
        /** Razorpay made the order's newest refund at 8:05 pm in India. */
        const atFivePastEight = (orderId: string) => {
          newest(orderId).created_at = Date.parse("2026-12-25T14:35:00Z") / 1000
        }
        /** An order of ₹1,598 of which ₹500 went back twice over: the bank had failed the first. */
        async function resent() {
          const id = await desk.placedPrepaid()
          expect(await refund(id, 500)).toEqual({ status: 200 })
          await sentAgain(id, 500)
          return id
        }
        const went500 = {
          status: 400,
          said: "Nothing was sent. Razorpay already made a refund of ₹500 at 8:05 pm on 25\u00a0December. If you mean to send another ₹500, choose a refund reason and press Refund again.",
        }

        it("is asked about with that refund's amount and its time at Razorpay, and goes with a reason", async () => {
          const id = await resent()
          expect(await refund(id, 500)).toEqual(went500)
          expect(await refund(id, 500)).toEqual(went500)
          expect(givenBack(id)).toEqual([500])

          expect(await refund(id, 500, { reason })).toEqual({ status: 200 })
          expect(givenBack(id)).toEqual([500, 500])
        })

        it("is asked about at the first press with a reason too, also when that refund couldn't be written on the order", async () => {
          const id = await desk.placedPrepaid()
          const write = jest
            .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
            .mockRejectedValue(new Error("Connection terminated unexpectedly"))
          expect((await refund(id, 500)).said).toMatch(/^The ₹500 went, but the store couldn't/)
          write.mockRestore()
          atFivePastEight(id)

          expect(await refund(id, 500, { reason })).toEqual(went500)
          expect(givenBack(id)).toEqual([500])
          expect(await refund(id, 500, { reason })).toEqual({ status: 200 })
          expect(givenBack(id)).toEqual([500, 500])
          expect((await operator.moneyOf(id)).recorded).toEqual([
            ...["capture 1598", "refund -500", "refund -500"],
          ])
        })

        it("is asked about a day later as well, and once more when Redis was emptied, until one has gone", async () => {
          const id = await resent()
          offset += 25 * 60 * 60_000
          expect(await refund(id, 500, { reason })).toEqual(went500)
          const notes = await redisClient().keys("refund-doubts:*")
          expect(await redisClient().del(...notes)).toBeGreaterThan(0)
          expect(await refund(id, 500, { reason })).toEqual(went500)
          expect(givenBack(id)).toEqual([500])

          expect(await refund(id, 500, { reason })).toEqual({ status: 200 })
          // That one was meant, and its answer was no words.
          expect(await refund(id, 500)).toEqual({ status: 200 })
          expect(givenBack(id)).toEqual([500, 500, 500])
        })

        it("is still asked about when Razorpay refused the press with a reason, and not a second time once that is put right", async () => {
          const id = await resent()
          await refund(id, 500)
          razorpay.refundMode(desk.razorpayOrderOf(id), "refused")
          expect((await refund(id, 500, { reason })).said).toMatch(/Nothing was sent\.$/)
          razorpay.refundMode(desk.razorpayOrderOf(id), "processed")
          expect(await refund(id, 500)).toEqual(went500)
          expect(await refund(id, 500, { reason })).toEqual({ status: 200 })
          expect(givenBack(id)).toEqual([500, 500])
        })

        it("is asked about anew when the bank failed that refund too, and it was sent once more", async () => {
          const id = await resent()
          await refund(id, 500)
          await sentAgain(id, 500)
          expect(await refund(id, 500, { reason })).toEqual(went500)
          expect(givenBack(id)).toEqual([500])
          expect(await refund(id, 500, { reason })).toEqual({ status: 200 })
        })

        it("is one question with whatever else there is to ask, and another amount isn't asked about", async () => {
          const id = await delivered()
          await received(id, 1)
          expect(await refund(id, 1400)).toEqual({ status: 200 })
          await sentAgain(id, 1400)

          expect(await refund(id, 99)).toEqual({ status: 200 })
          expect(await refund(id, 1400, { reason })).toEqual({
            status: 400,
            said: "Nothing was sent. Razorpay already made a refund of ₹1,400 at 8:05 pm on 25\u00a0December. This order owes nothing more for the pieces that came back. If you mean it all the same, choose a refund reason and press Refund again.",
          })
          expect(givenBack(id)).toEqual([1400, 99])
          expect(await refund(id, 1400, { reason })).toEqual({ status: 200 })
          expect(givenBack(id)).toEqual([1400, 99, 1400])
        })
      })
    })
  },
})
