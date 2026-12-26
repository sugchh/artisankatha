import { istDate } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { now, overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { redisClient } from "../../src/lib/redis"
import { REFUNDS_MODULE } from "../../src/modules/refunds"
import type RefundsModuleService from "../../src/modules/refunds/service"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// An order's refund that didn't go and waits for the operator (ADR 0200), on the booted backend: one
// pressed in Admin that never reached Razorpay, and one that Razorpay took and its bank failed. Sentry
// hears of each every day, and Order operations lists it, until it is dealt with. Beside them it says what a
// cancelled order has still to refund, which the store tries again by itself.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "waiting-refunds",
  testSuite: ({ api, getContainer }) => {
    describe("a refund that waits for the operator", () => {
      let container: MedusaContainer
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let headers: Record<string, string>
      let sentry: ReturnType<typeof recordSentry>
      let restoreClock: () => void = () => {}
      let offset = 0

      const later = (ms: number) => (offset += ms)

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
        const place = orderPlacer({
          ...{ api, headers: storefront, regionId: regions[0]!.id, razorpay },
        })
        const fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin: headers, storefront, fixture, place })
      })
      beforeEach(() => {
        offset = 0
        razorpay.reset()
        jest
          .spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
          .mockImplementation(() => {})
        sentry = recordSentry()
      })
      afterEach(async () => {
        await eventsHaveRun()
        // A case that fails halfway leaves its faults behind.
        jest.restoreAllMocks()
        await sentry.close()
      })
      afterAll(() => restoreClock())

      /** A run of the job: what it took up of the orders' refunds. */
      const job = async () =>
        (await runFollowUpJob(container))?.filter(({ key }) => key.startsWith("refunds:"))
      const tookUp = (id: string, outcome: "done" | "reported" | "failed") => [
        { key: `refunds:${id}`, outcome },
      ]
      const told = (id: string) => sentry.reported(id, "order_id")
      const pressAgain = (amount: string) => ({
        label: "refund_failed",
        value: `The ${amount} refund pressed in Admin never reached Razorpay, so nothing went. Press Refund again if it is still to go, unless you have pressed it since`,
      })
      /** What Order operations shows of the order. */
      const panel = async (id: string) =>
        (await api.get(`/admin/orders/${id}/shipments`, { headers })).data
      /** The refunds that it lists as never sent, in rupees. */
      const listed = async (id: string) =>
        ((await panel(id)).unsent_refunds ?? []).map(
          ({ amount_paise }: { amount_paise: number }) => amount_paise / 100
        )
      /** Every row that the store has, or had, of the order's refunds that wait. */
      const kept = (id: string) =>
        container.resolve<RefundsModuleService>(REFUNDS_MODULE).listWaitingRefunds({ order_id: id })
      /** What Razorpay gave back of an order, in rupees, a refund that its bank failed left out. */
      const givenBack = (id: string) =>
        razorpay
          .refundsOf(desk.razorpayOrderOf(id))
          .filter(({ status }) => status !== "failed")
          .map(({ amount }) => amount / 100)

      /** Refund pressed on an order while Razorpay is away, which makes none. */
      async function pressedInVain(id: string, amount: number) {
        razorpay.refundMode(desk.razorpayOrderOf(id), "away")
        const { data } = await operator.refund(id, amount)
        expect(String(data.message)).toMatch(/nobody knows yet/)
        razorpay.refundMode(desk.razorpayOrderOf(id), "processed")
      }
      /** An order of ₹1,598 paid online, of which such a refund was pressed. */
      async function neverArrived(amount: number) {
        const id = await desk.placedPrepaid()
        await pressedInVain(id, amount)
        return id
      }
      /** A refund of the order that the operator makes in Razorpay's dashboard, in rupees. */
      async function madeByHand(id: string, amount: number) {
        const fields = "payment_collections.payments.data"
        const { data } = await api.get(`/admin/orders/${id}?fields=${fields}`, { headers })
        const [payment] = data.order.payment_collections[0].payments
        razorpay.made(payment.data.razorpay_payment_id, amount * 100)
      }
      const refunded = async (id: string, amount: number) =>
        expect((await operator.refund(id, amount)).status).toBe(200)
      const cancelled = async (id: string) =>
        expect((await operator.press(`/admin/orders/${id}/cancel`)).status).toBe(200)
      /** Dismiss, on a refund of an order. */
      const dismiss = async (id: string, refundId: string) =>
        (await operator.press(`/admin/orders/${id}/refunds/${refundId}/dismiss`)).status

      describe("since it never reached Razorpay", () => {
        it("is told every day, also when Sentry lost the first report and Redis was emptied, and listed from the first", async () => {
          const id = await neverArrived(500)
          expect(await listed(id)).toEqual([])

          later(11 * MINUTE)
          expect(await sentry.away(job)).toEqual(tookUp(id, "done"))
          expect(await told(id)).toEqual([])
          expect(await listed(id)).toEqual([500])

          later(23 * HOUR)
          expect(await job()).toEqual([])
          later(HOUR)
          expect(await job()).toEqual(tookUp(id, "reported"))
          expect(await told(id)).toEqual([pressAgain("₹500")])

          await redisClient().flushdb()
          later(5 * MINUTE)
          expect(await job()).toEqual([])
          later(60 * DAY)
          expect(await job()).toEqual(tookUp(id, "reported"))
          expect(await listed(id)).toEqual([500])
          expect(givenBack(id)).toEqual([])
        })

        it("is an issue of its own in Sentry for each order and each day", async () => {
          const orders = [await neverArrived(500), await neverArrived(500)]
          const days: string[] = []
          for (const wait of [11 * MINUTE, DAY]) {
            later(wait)
            await job()
            days.push(istDate(now()))
          }
          expect(new Set(days).size).toBe(2)
          for (const id of orders) {
            expect(await sentry.issuesOf(id, "order_id")).toEqual(
              days.map((day) => `refund_failed ${id} ${day}`)
            )
          }
        })

        it("is over once a refund of its amount went, and not once another amount did", async () => {
          const id = await neverArrived(500)
          later(11 * MINUTE)
          await job()
          await refunded(id, 300)
          expect(await listed(id)).toEqual([500])
          await refunded(id, 500)
          expect(await listed(id)).toEqual([])

          later(DAY)
          expect(await job()).toEqual([])
          expect(await told(id)).toEqual([pressAgain("₹500")])
          expect(givenBack(id)).toEqual([300, 500])
          // Another of the same amount that goes later isn't in question.
          later(DAY)
          expect(await job()).toEqual([])
          expect(await listed(id)).toEqual([])
        })

        it("is over once the order is cancelled, which gives back everything", async () => {
          const id = await neverArrived(500)
          later(11 * MINUTE)
          await job()
          await cancelled(id)
          expect(await listed(id)).toEqual([])
          later(DAY)
          expect(await job()).toEqual([])
          expect(await told(id)).toEqual([pressAgain("₹500")])
          expect(givenBack(id)).toEqual([1598])
        })

        it("is never listed when a refund from Razorpay's dashboard took its place", async () => {
          const id = await neverArrived(500)
          await madeByHand(id, 500)
          later(11 * MINUTE)
          expect(await job()).toEqual(tookUp(id, "done"))
          expect(await told(id)).toEqual([
            expect.objectContaining({ value: expect.stringMatching(/Nothing is left to do/) }),
          ])
          expect(await kept(id)).toEqual([])
          later(DAY)
          expect(await job()).toEqual([])
          expect(await told(id)).toHaveLength(1)
        })

        it("is over once the dashboard gave its amount back later, or all that the payment had, and names any other amount from there", async () => {
          const [same, more] = [await neverArrived(500), await neverArrived(500)]
          later(11 * MINUTE)
          await job()
          await madeByHand(same, 500)
          await madeByHand(more, 700)
          later(DAY)
          expect(await job()).toEqual([
            { key: `refunds:${same}`, outcome: "done" },
            { key: `refunds:${more}`, outcome: "done" },
          ])
          expect(await listed(same)).toEqual([])
          expect(await told(same)).toHaveLength(1)
          expect(await panel(more)).toMatchObject({
            unsent_refunds: [{ amount_paise: 50_000, beside_paise: [70_000] }],
          })
          expect((await told(more)).at(-1)!.value).toMatch(
            /never reached Razorpay\. ₹700 went back from its dashboard since then, .* only if it is still to go as well$/
          )

          await madeByHand(more, 898)
          later(DAY)
          expect(await job()).toEqual(tookUp(more, "done"))
          expect(await told(more)).toHaveLength(2)
          expect(await listed(more)).toEqual([])
        })

        it("is one refund still when the next press for it never arrives either, and the operator is told again", async () => {
          const id = await neverArrived(500)
          later(11 * MINUTE)
          await job()
          const [first] = (await panel(id)).unsent_refunds
          later(HOUR)
          await pressedInVain(id, 500)
          // Nobody knows of it just now.
          expect(await listed(id)).toEqual([])
          later(11 * MINUTE)
          expect(await job()).toEqual(tookUp(id, "done"))
          expect(await told(id)).toEqual([pressAgain("₹500"), pressAgain("₹500")])
          const [second, ...others] = (await panel(id)).unsent_refunds
          expect(others).toEqual([])
          expect(new Date(second.asked_at).getTime()).toBeGreaterThan(
            new Date(first.asked_at).getTime()
          )
        })

        it("waits an hour for the next look, and not five minutes, when Razorpay is away as its day comes", async () => {
          const id = await neverArrived(500)
          later(11 * MINUTE)
          await job()
          razorpay.outage(desk.razorpayOrderOf(id), "down")
          later(DAY)
          expect(await job()).toEqual(tookUp(id, "failed"))
          later(5 * MINUTE)
          expect(await job()).toEqual([])
          razorpay.outage(desk.razorpayOrderOf(id), "up")
          later(HOUR)
          expect(await job()).toEqual(tookUp(id, "reported"))
          expect((await told(id)).filter(({ value }) => /never reached/.test(value!))).toHaveLength(
            2
          )
        })

        it("is told no more once the operator dismissed it, and the store keeps who did and when", async () => {
          const id = await neverArrived(500)
          later(11 * MINUTE)
          await job()
          const [{ id: refundId }] = (await panel(id)).unsent_refunds
          later(HOUR)
          const at = now().getTime()
          expect(await dismiss(id, refundId)).toBe(200)
          expect(await listed(id)).toEqual([])
          later(DAY)
          expect(await job()).toEqual([])
          expect(await told(id)).toHaveLength(1)

          // Pressed in a second tab too, it stays as the first press had it.
          expect(await dismiss(id, refundId)).toBe(200)
          const { data } = await api.get("/admin/users/me", { headers })
          const [row, ...more] = await kept(id)
          expect(row).toMatchObject({ dismissed_by: data.user.id, amount_paise: 50_000 })
          expect(new Date(row!.dismissed_at!).getTime() - at).toBeLessThan(MINUTE)
          expect(more).toEqual([])
          // The next one that never arrives is another.
          await pressedInVain(id, 500)
          later(11 * MINUTE)
          await job()
          expect(await listed(id)).toEqual([500])
          expect(await told(id)).toHaveLength(2)
        })

        it("is dismissed on its own order alone, and by the operator", async () => {
          const [id, other] = [await neverArrived(500), await desk.placedPrepaid()]
          later(11 * MINUTE)
          await job()
          const [{ id: refundId }] = (await panel(id)).unsent_refunds
          expect(await dismiss(other, refundId)).toBe(404)
          expect(await dismiss(id, "ref%00")).toBe(400)
          const path = `/admin/orders/${id}/refunds/${refundId}/dismiss`
          const { status } = await api.post(path, {}, { validateStatus: () => true })
          expect(status).toBe(401)
          expect(await listed(id)).toEqual([500])
        })
      })

      describe("since Razorpay took it and its bank failed it", () => {
        /** An order of which ₹500 went back, and Razorpay failed that afterwards. */
        async function bounced() {
          const id = await desk.placedPrepaid()
          await refunded(id, 500)
          razorpay.refundsOf(desk.razorpayOrderOf(id))[0]!.status = "failed"
          return id
        }
        const waits = {
          label: "refund_failed",
          value:
            "Razorpay took a refund and failed it afterwards, so ₹500 is still to go to the shopper. The store doesn't send it by itself: press Send it again under Order operations on the order's page",
        }
        /** The refunds that Order operations offers to send again. */
        const offered = async (id: string) => (await panel(id)).failed_refunds ?? []
        const sentAgain = async (id: string) => {
          const [{ id: refundId }] = await offered(id)
          const path = `/admin/orders/${id}/refunds/${refundId}/send-again`
          return (await operator.pressed(path)).amount_paise
        }

        it("is told every day after the job's 30 days too, until it is sent again", async () => {
          const id = await bounced()
          later(11 * MINUTE)
          expect(await job()).toEqual(tookUp(id, "reported"))
          await redisClient().flushdb()
          for (const wait of [40 * DAY, DAY]) {
            later(wait)
            expect(await job()).toEqual(tookUp(id, "reported"))
          }
          expect((await told(id)).slice(0, 2)).toEqual([waits, waits])

          expect(await sentAgain(id)).toBe(50_000)
          later(DAY)
          expect(await job()).toEqual([])
          expect(await offered(id)).toEqual([])
          expect(givenBack(id)).toEqual([500])
        })

        it("is told of again when it fails again, days after it was sent again and long after the job's 30 days", async () => {
          const id = await bounced()
          const order = desk.razorpayOrderOf(id)
          later(11 * MINUTE)
          await job()
          later(40 * DAY)
          razorpay.refundMode(order, "working")
          expect(await sentAgain(id)).toBe(50_000)
          for (const wait of [DAY, DAY]) {
            later(wait)
            expect(await job()).toEqual([])
          }
          expect(await told(id)).toEqual([waits])

          razorpay.refundMode(order, "failed")
          later(DAY)
          expect(await job()).toEqual(tookUp(id, "reported"))
          expect(await told(id)).toEqual([waits, waits])

          razorpay.refundMode(order, "processed")
          expect(await sentAgain(id)).toBe(50_000)
          later(DAY)
          expect(await job()).toEqual([])
          expect((await kept(id)).filter(({ ended_at }) => !ended_at)).toEqual([])
          expect(givenBack(id)).toEqual([500])
        })

        it("is told on a cancelled order as well, whose rest goes by itself", async () => {
          const id = await bounced()
          await cancelled(id)
          later(DAY)
          expect(await job()).toEqual(tookUp(id, "reported"))
          expect(await told(id)).toEqual([waits, waits])
          expect(givenBack(id)).toEqual([1098])
        })

        it("is told no more once the operator dismissed it, keeps its Send it again, and is told again when it fails again", async () => {
          const id = await bounced()
          later(11 * MINUTE)
          await job()
          const [first] = await offered(id)
          expect(first.dismissed_at).toBeUndefined()
          expect(await dismiss(id, first.id)).toBe(200)
          expect(await offered(id)).toEqual([{ ...first, dismissed_at: expect.any(String) }])
          later(DAY)
          expect(await job()).toEqual([])
          expect(await told(id)).toEqual([waits])

          expect(await sentAgain(id)).toBe(50_000)
          expect(await offered(id)).toEqual([])
          razorpay.refundsOf(desk.razorpayOrderOf(id))[1]!.status = "failed"
          expect(await offered(id)).toEqual([first])
          later(DAY)
          expect(await job()).toEqual(tookUp(id, "reported"))
          expect(await told(id)).toEqual([waits, waits])
        })

        it("can be dismissed before the store has told of it", async () => {
          const id = await bounced()
          const [{ id: refundId }] = await offered(id)
          expect(await dismiss(id, refundId)).toBe(200)
          later(11 * MINUTE)
          expect(await job()).toEqual([])
          expect(await told(id)).toEqual([])
          expect(await offered(id)).toHaveLength(1)

          // Sent again, and failed again: that one can be too.
          await sentAgain(id)
          razorpay.refundsOf(desk.razorpayOrderOf(id))[1]!.status = "failed"
          expect((await offered(id))[0].dismissed_at).toBeUndefined()
          expect(await dismiss(id, refundId)).toBe(200)
          expect((await offered(id))[0].dismissed_at).toEqual(expect.any(String))
          later(DAY)
          expect(await job()).toEqual([])
          expect(await told(id)).toEqual([])
        })
      })

      describe("and what a cancelled order has still to refund", () => {
        /** What Order operations says of that, in rupees, and whether the store goes on trying. */
        const still = async (id: string) => {
          const { still_to_refund } = await panel(id)
          return (
            still_to_refund && [still_to_refund.amount_paise / 100, still_to_refund.tries_again]
          )
        }
        const bank = (id: string, mode: "refused" | "processed" | "failed" | "away") =>
          razorpay.refundMode(desk.razorpayOrderOf(id), mode)
        /** A cancelled order of ₹1,598 whose cash the store has. */
        async function cancelledInCash() {
          const id = await desk.placedCod()
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: ["payment_collections.payments.id"],
            filters: { id },
          })
          const payment_id = String(data[0]!.payment_collections![0]!.payments![0]!.id)
          await capturePaymentWorkflow(container).run({ input: { payment_id } })
          await cancelled(id)
          return id
        }

        it("is what Razorpay refused at Cancel order, until the job has given it back", async () => {
          const id = await desk.placedPrepaid()
          expect(await still(id)).toBeUndefined()
          bank(id, "refused")
          await cancelled(id)
          expect(await still(id)).toEqual([1598, true])

          later(11 * MINUTE)
          expect(await job()).toEqual(tookUp(id, "failed"))
          expect(await still(id)).toEqual([1598, true])

          bank(id, "processed")
          later(HOUR)
          expect(await job()).toEqual(tookUp(id, "done"))
          expect(await still(id)).toBeUndefined()
          expect(givenBack(id)).toEqual([1598])
        })

        it("isn't a part that was marked as paid, nor cash, which the operator sends by UPI", async () => {
          const id = await desk.placedPrepaid()
          await operator.edited(id, { quantity: 2 })
          expect((await (await operator.markAsPaid(id))()).status).toBe(200)
          bank(id, "refused")
          await cancelled(id)
          expect(await still(id)).toEqual([1598, true])
          bank(id, "processed")
          later(11 * MINUTE)
          await job()
          expect(await still(id)).toBeUndefined()

          const cash = await cancelledInCash()
          expect((await desk.pageOf(cash)).refund_owed_paise).toBe(159_800)
          expect(await still(cash)).toBeUndefined()
        })

        it("isn't said by Refund to be sent by itself either, of cash or of less than Razorpay refunds", async () => {
          const cash = await cancelledInCash()
          const note = "AXIS123456789012"
          expect((await operator.refund(cash, 1000, { note })).data.message).toBe(
            "This order is cancelled, so everything left of it goes back. It was paid in cash, and nobody sends that by itself: send the shopper the ₹1,598 by UPI first, if you haven't yet, then refund ₹1,598 with only the transfer's UTR (12 to 22 letters and digits) as the note. Nothing was written down."
          )
          expect((await operator.refund(cash, 1598, { note })).status).toBe(200)

          const id = await desk.placedPrepaid()
          await refunded(id, 1597.5)
          await cancelled(id)
          expect(await still(id)).toBeUndefined()
          expect((await operator.refund(id, 1598)).data.message).toBe(
            "This order is cancelled, and everything paid for it has gone back. Nothing was sent."
          )
        })

        it("isn't a refund that the bank failed, whose own line has its button, but the rest", async () => {
          const whole = await desk.placedPrepaid()
          await cancelled(whole)
          razorpay.refundsOf(desk.razorpayOrderOf(whole))[0]!.status = "failed"
          expect(await still(whole)).toBeUndefined()
          expect((await panel(whole)).failed_refunds).toMatchObject([{ amount_paise: 159_800 }])

          const part = await desk.placedPrepaid()
          await refunded(part, 500)
          razorpay.refundsOf(desk.razorpayOrderOf(part))[0]!.status = "failed"
          bank(part, "refused")
          await cancelled(part)
          expect(await still(part)).toEqual([1098, true])
          expect((await panel(part)).failed_refunds).toMatchObject([{ amount_paise: 50_000 }])
        })

        it("waits for Refund once the store's 30 days are over, and says so", async () => {
          const id = await desk.placedPrepaid()
          bank(id, "refused")
          await cancelled(id)
          later(30 * DAY - HOUR)
          expect(await job()).toEqual(tookUp(id, "failed"))
          expect(await still(id)).toEqual([1598, true])

          later(2 * HOUR)
          expect(await still(id)).toEqual([1598, false])
          later(DAY)
          bank(id, "processed")
          expect(await job()).toEqual([])
          expect(givenBack(id)).toEqual([])

          // Admin's form starts with the whole payment, which isn't always what is left.
          expect((await operator.refund(id, 500)).data.message).toBe(
            "This order is cancelled, so everything left of it goes back. The store has stopped trying. To send it, refund ₹1,598."
          )
          await refunded(id, 1598)
          expect(await still(id)).toBeUndefined()
          expect(givenBack(id)).toEqual([1598])
        })

        it("is the store's to try again when a press after the 30 days had no answer, and the job then finds out", async () => {
          const id = await desk.placedPrepaid()
          bank(id, "refused")
          await cancelled(id)
          // A press has the machine's own time in Medusa's row of it, so the cancellation is put back.
          await container
            .resolve(ContainerRegistrationKeys.PG_CONNECTION)
            .raw(`update "order" set canceled_at = ? where id = ?`, [
              new Date(Date.now() - 40 * DAY),
              id,
            ])
          expect(await still(id)).toEqual([1598, false])
          await pressedInVain(id, 1598)
          expect(await still(id)).toEqual([1598, true])

          later(11 * MINUTE)
          expect(await job()).toEqual(tookUp(id, "done"))
          expect(await still(id)).toBeUndefined()
          expect(givenBack(id)).toEqual([1598])
        })

        it("is the store's to try again for as long as a refund that the bank failed has it look each day", async () => {
          const id = await desk.placedPrepaid()
          await refunded(id, 500)
          razorpay.refundsOf(desk.razorpayOrderOf(id))[0]!.status = "failed"
          bank(id, "refused")
          await cancelled(id)
          later(40 * DAY)
          expect(await still(id)).toEqual([1098, true])
          expect(await job()).toEqual(tookUp(id, "failed"))

          const [{ id: refundId }] = (await panel(id)).failed_refunds
          expect(await dismiss(id, refundId)).toBe(200)
          expect(await still(id)).toEqual([1098, false])
          later(DAY)
          expect(await job()).toEqual([])
        })
      })
    })
  },
})
