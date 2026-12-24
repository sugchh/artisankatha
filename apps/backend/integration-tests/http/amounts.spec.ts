import {
  AccountOrdersResponse,
  CLIENT_IP_HEADER,
  ERROR_CODES,
  OrderViewResponse,
  TURNSTILE_TOKEN_HEADER,
  toPaise,
  type GstRateClass,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  confirmOrderEditRequestWorkflow,
  orderEditUpdateItemQuantityWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CatalogFixture } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, shipOrder, type Line, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { readCourierOrder, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// One amount, worked out once (ADR 0194), on the booted backend: what a discount leaves of an order is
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
      let restoreClock: () => void
      /** How far ahead of the wall clock the store is, in milliseconds. */
      let later = 0
      let pieces = 0

      const piece = async (price: number, gst_rate_class: GstRateClass = "flat_5") => {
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

      /** A cart's payment attempts, the newest first. */
      const attemptsOf = (cart_id: string) =>
        container
          .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
          .listPaymentAttempts({ cart_id }, { order: { created_at: "DESC" } })
      /** An address of its own, and the security check's token that a cash press carries. */
      const fromHere = () => ({
        [CLIENT_IP_HEADER]: clientIp(),
        [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
      })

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
        restoreClock = overrideClock(() => new Date(Date.now() + later))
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

      beforeEach(() => {
        later = 0
        razorpay.reset()
      })

      afterAll(() => restoreClock())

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

        it("can be ended or made smaller in Admin when it takes a fixed amount off the delivery from before, and not made, started again or made bigger", async () => {
          const { data } = await promotion("OLDFORTY", percentOffDelivery(40))
          const { id } = data.promotion
          const path = `/admin/promotions/${id}`
          const asBefore = () =>
            dbConnection.raw(
              `update promotion_application_method set type = 'fixed' where promotion_id = ?`,
              [id]
            )
          const saved = async (change: object) => (await operator.press(path, change)).status
          const method = (value: number, type = "fixed") => ({
            application_method: { type, value },
          })
          const refused = await operator.press(path, method(40))
          expect(refused).toMatchObject({
            status: 400,
            data: { message: expect.stringContaining("OLDFORTY takes a fixed amount off") },
          })
          await asBefore()

          expect(await saved(method(41))).toBe(400)
          expect(await saved(method(30))).toBe(200)
          expect(await saved({ code: "OLDTHIRTY" })).toBe(200)
          const campaign = {
            name: "Old",
            campaign_identifier: "OLD",
            ends_at: "2026-01-02T00:00:00Z",
          }
          const { campaign: over } = await operator.pressed("/admin/campaigns", campaign)
          expect(await saved({ campaign_id: over.id })).toBe(200)
          expect(await saved({ status: "inactive" })).toBe(200)
          expect(await saved({ status: "active" })).toBe(400)
          expect(await saved(method(30, "percentage"))).toBe(200)
          expect(await saved({ status: "active" })).toBe(200)
          const { data: now } = await api.get(path, { headers: admin })
          expect(now.promotion).toMatchObject({
            ...{ code: "OLDTHIRTY", status: "active" },
            application_method: { type: "percentage", value: 30 },
          })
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

        describe("that ends", () => {
          /** 20% off every piece, with the budget of a campaign when it has one; and how to end it. */
          const offer = async (code: string, budget?: Readonly<Record<string, unknown>>) => {
            const { status, data } = await promotion(code, percentOffPieces(20))
            if (status !== 200) throw new Error(`Admin refused ${code}: ${data?.message}`)
            const path = `/admin/promotions/${data.promotion.id}`
            const { campaign } = await operator.pressed("/admin/campaigns", {
              ...{ name: code, campaign_identifier: code, ...(budget && { budget }) },
            })
            await operator.pressed(path, { campaign_id: campaign.id })
            const budgetOf = async () => {
              const { data: now } = await api.get(`/admin/campaigns/${campaign.id}`, {
                headers: admin,
              })
              return now.campaign.budget
            }
            return {
              code,
              budgetOf,
              switchedOff: () => operator.pressed(path, { status: "inactive" }),
              deleted: () => api.delete(path, { headers: admin }),
              over: () =>
                operator.pressed(`/admin/campaigns/${campaign.id}`, {
                  ...{ starts_at: "2026-01-01T00:00:00Z", ends_at: "2026-01-02T00:00:00Z" },
                }),
              /** Another shopper's order takes a use. */
              used: async () => {
                await paidOnline([{ piece: await piece(999) }], await buyer(), code)
              },
            }
          }
          const once = { type: "usage", limit: 1 }
          const onceEach = { type: "use_by_attribute", attribute: "customer_id", limit: 1 }

          /** Pay pressed for a piece of ₹999 with the code, by an account of its own or a given one. */
          const pressed = async (code: string, given?: Record<string, string>) => {
            const owner = given ?? (await buyer())
            const lines = [{ piece: await piece(999) }]
            return { owner, ...(await place.pressedPay(lines, KOLKATA, owner, code)) }
          }
          type Pressed = Awaited<ReturnType<typeof pressed>>
          /** Pay pressed as far back as the store's clock is put, its attempt's row made then too. */
          const pressedBefore = async (code: string, owner: Record<string, string>) => {
            const one = await pressed(code, owner)
            await container
              .resolve(ContainerRegistrationKeys.PG_CONNECTION)("payment_attempt")
              .where({ cart_id: one.cartId })
              .update({ created_at: new Date(Date.now() + later) })
            return one
          }
          /** The first second of the payments that Razorpay made after the hold was over. */
          const AFTER = 11 * 60_000
          /** The payment comes back whole, for a reason that isn't the shopper's, and no order is made. */
          const givenBack = async ({ cartId }: Pressed, confirmed: Record<string, unknown>) => {
            expect(confirmed).toMatchObject({ order: null, refund_reason: "order_not_made" })
            const [attempt] = await attemptsOf(cartId)
            expect(attempt).toMatchObject({ order_id: null, last_error: "order_not_made" })
            const refunds = razorpay.asked.filter(({ call }) => call.startsWith("POST /payments/"))
            expect(refunds.map(({ body }) => body.amount)).toEqual([89_820])
          }
          const kept = async ({ owner }: Pressed, confirmed: Record<string, any>) => {
            expect(confirmed.status).toBe("converted")
            // ₹999 less a fifth, and ₹99.
            const { totals } = await pageOf(confirmed.order.id, owner)
            expect(totals.total_paise).toBe(89_820)
          }

          it("before the press is taken off by the backend itself, online and in cash, and the next press pays the full price", async () => {
            const spent = { type: "spend", currency_code: "inr", limit: 250 }
            const ways = [
              ["USEDUP", once, "used"],
              ["OVERSPENT", spent, "used"],
              ["SWITCHEDOFF", undefined, "switchedOff"],
              ["OVER", undefined, "over"],
              ["DELETED", undefined, "deleted"],
            ] as const
            for (const [code, budget, end] of ways) {
              const promo = await offer(code, budget)
              const bags = [] as Awaited<ReturnType<OrderPlacer["deliveredBag"]>>[]
              for (const owner of [await buyer(), await buyer()]) {
                const lines = [{ piece: await piece(999) }]
                bags.push(await place.deliveredBag(lines, KOLKATA, owner, code))
              }
              await promo[end]()

              for (const [index, provider] of (["razorpay", "cod"] as const).entries()) {
                const bag = bags[index]!
                const press = (total: number) =>
                  api.post(
                    `/store/carts/${bag.cartId}/payment-attempts`,
                    { provider, total_paise: toPaise(total) },
                    { headers: { ...bag.as.headers, ...fromHere() }, validateStatus: () => true }
                  )
                expect(bag.total).toBe(898.2)
                const refused = await press(bag.total)
                const { data } = await api.get(`/store/carts/${bag.cartId}?fields=total`, bag.as)
                const taken = await press(1098)
                expect({
                  ...{ code, provider, status: refused.status, why: refused.data.code },
                  ...{ total: data.cart.total, then: taken.status },
                  amount: taken.data.amount_paise,
                }).toEqual({
                  ...{ code, provider, status: 409, why: "total_changed" },
                  ...{ total: 1098, then: 200, amount: 109_800 },
                })
              }
            }
          })

          it("while the shopper pays in time stays theirs, whichever way it ends, though the store hears of the payment late", async () => {
            const used = await offer("LASTONE", once)
            const [first, second] = [await pressed("LASTONE"), await pressed("LASTONE")]
            await kept(first, (await first.pay()).confirmed)
            await kept(second, (await second.pay()).confirmed)
            expect(await used.budgetOf()).toMatchObject({ limit: 1, used: 1 })

            for (const [code, end] of [
              ["ENDING", "switchedOff"],
              ["GOING", "deleted"],
              ["CLOSING", "over"],
            ] as const) {
              const promo = await offer(code)
              const one = await pressed(code)
              await promo[end]()
              const { created_at } = razorpay.now()
              // Paid now. Nothing told the store until the hold was long over, as after a dead backend.
              later = AFTER
              await kept(one, (await one.pay({ created_at })).confirmed)
              later = 0
            }
          })

          it("leaves the bag of the shopper who is paying as it is when they press Pay again", async () => {
            const promo = await offer("PRESSEDTWICE")
            const one = await pressed("PRESSEDTWICE")
            await promo.switchedOff()

            const again = await api.post(
              `/store/carts/${one.cartId}/payment-attempts`,
              { provider: "razorpay", total_paise: 89_820 },
              { headers: { ...one.as.headers, ...fromHere() }, validateStatus: () => true }
            )

            expect(again.status).toBe(200)
            const attempts = await attemptsOf(one.cartId)
            expect(attempts.map(({ id }) => id)).toEqual([again.data.attempt_id])
            await kept(one, (await one.pay()).confirmed)
          })

          it("goes the same way when a backend died as it made the order", async () => {
            const promo = await offer("CRASHED")
            const one = await pressed("CRASHED")
            await promo.switchedOff()
            const { created_at } = razorpay.now()
            // What a dead backend leaves: settling, with the hold moved on for as long as it could take.
            const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
            const [attempt] = await attemptsOf(one.cartId)
            const expires_at = new Date(Date.now() + 40 * 60_000)
            await checkout.updatePaymentAttempts({
              ...{ id: attempt!.id, status: "settling", expires_at },
            })

            later = AFTER
            await kept(one, (await one.pay({ created_at })).confirmed)

            const other = await offer("CRASHEDLATE")
            later = 0
            const two = await pressed("CRASHEDLATE")
            await other.switchedOff()
            const [left] = await attemptsOf(two.cartId)
            await checkout.updatePaymentAttempts({
              ...{ id: left!.id, status: "settling", expires_at },
            })
            later = AFTER
            razorpay.asked.length = 0
            await givenBack(two, (await two.pay()).confirmed)
          })

          it("before a payment that came after the hold gives the money back, whichever way it ended", async () => {
            for (const [code, budget, end] of [
              ["LATEUSED", once, "used"],
              ["LATEOFF", undefined, "switchedOff"],
              ["LATEGONE", undefined, "deleted"],
            ] as const) {
              const promo = await offer(code, budget)
              const one = await pressed(code)
              await promo[end]()
              later = AFTER
              razorpay.asked.length = 0
              await givenBack(one, (await one.pay()).confirmed)
              later = 0
            }
          })

          it("is kept past its limit once for an account, and never past what each shopper may use", async () => {
            for (const [code, budget] of [
              ["ONEEACH", onceEach],
              ["ONEALTOGETHER", once],
            ] as const) {
              await offer(code, budget)
              const owner = await buyer()
              // Its first window, of eleven minutes ago, was paid in time, and the store hasn't heard.
              later = -AFTER
              const first = await pressedBefore(code, owner)
              const inTime = razorpay.now()
              later = 0
              const second = await pressed(code, owner)
              if (code === "ONEALTOGETHER") {
                // The one use goes to somebody else, so that both ask for one that is gone.
                await paidOnline([{ piece: await piece(999) }], await buyer(), code)
              }
              await kept(second, (await second.pay()).confirmed)
              razorpay.asked.length = 0
              await givenBack(first, (await first.pay(inTime)).confirmed)
            }

            // And the other way round: the use that is gone is the shopper's own.
            await offer("ONEEACHBACK", onceEach)
            const owner = await buyer()
            later = -AFTER
            const first = await pressedBefore("ONEEACHBACK", owner)
            const inTime = razorpay.now()
            later = 0
            const second = await pressed("ONEEACHBACK", owner)
            await kept(first, (await first.pay(inTime)).confirmed)
            razorpay.asked.length = 0
            await givenBack(second, (await second.pay()).confirmed)
          })

          it("is never kept in cash: two presses at once for its last use make one order and one refusal", async () => {
            const { code, budgetOf } = await offer("LASTINCASH", once)
            const bags = await Promise.all(
              [await buyer(), await buyer()].map(async (owner) => {
                const lines = [{ piece: await piece(999) }]
                return place.deliveredBag(lines, KOLKATA, owner, code)
              })
            )

            const answers = await Promise.all(
              bags.map(({ cartId, as }) =>
                api.post(
                  `/store/carts/${cartId}/payment-attempts`,
                  { provider: "cod", total_paise: 89_820 },
                  { headers: { ...as.headers, ...fromHere() }, validateStatus: () => true }
                )
              )
            )

            expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
            const lost = answers.findIndex(({ status }) => status === 409)
            expect(answers[lost]!.data.code).toBe("total_changed")
            expect(await budgetOf()).toMatchObject({ limit: 1, used: 1 })
            // The bag says what it comes to now, and holds nothing.
            const { cartId, as } = bags[lost]!
            const { data } = await api.get(`/store/carts/${cartId}?fields=total`, as)
            expect(data.cart.total).toBe(1098)
            expect(await attemptsOf(cartId)).toMatchObject([
              { status: "expired", end_reason: "abandoned" },
            ])
          })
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

        it("comes back to what it was when the piece that an edit added goes out again, whatever the way there", async () => {
          const hundredOff = {
            ...{ type: "fixed", target_type: "order", allocation: "across", value: 100 },
          }
          await promotion("HUNDREDOFF", hundredOff)
          const owner = await buyer()
          const single = [{ piece: await piece(1500) }]
          const online = await paidOnline(single, owner, "HUNDREDOFF")
          const cash = await place.placedCod(single, KOLKATA, owner, "HUNDREDOFF")
          expect(online.charged).toBe(149_900)

          for (const orderId of [online.order_id, cash]) {
            for (const quantity of [2, 1, 3, 2, 1]) await operator.edited(orderId, { quantity })
            expect((await operator.moneyOf(orderId)).outstanding).toBe(orderId === cash ? 1499 : 0)
            expect(await shipped(orderId)).toBe(149_900)
          }

          // One of seven out and in again.
          const seven = [{ piece: await piece(700), quantity: 7 }]
          const more = await paidOnline(seven, owner, "HUNDREDOFF")
          for (const quantity of [6, 7]) await operator.edited(more.order_id, { quantity })
          expect((await operator.moneyOf(more.order_id)).outstanding).toBe(0)
          expect((await pageOf(more.order_id, owner)).totals.total_paise).toBe(480_000)
        })

        it("gives an added piece a discount no further than the promotion goes", async () => {
          const onOne = { ...percentOffPieces(50), max_quantity: 1 }
          expect((await promotion("HALFONONE", onOne)).status).toBe(200)
          const both = await piece(900)
          const freeThird = {
            ...{ type: "percentage", target_type: "items", allocation: "each", value: 100 },
            ...{ max_quantity: 10, apply_to_quantity: 1, buy_rules_min_quantity: 2 },
            buy_rules: [
              { attribute: "items.product.id", operator: "eq", values: [both.product_id] },
            ],
            target_rules: [
              { attribute: "items.product.id", operator: "eq", values: [both.product_id] },
            ],
          }
          const made = await promotion("TWOGETONE", freeThird, { type: "buyget" })
          expect(made).toMatchObject({ status: 200 })
          const totalOf = async (code: string, line: Line, quantity: number) => {
            const orderId = await place.placedCod([line], KOLKATA, await buyer(), code)
            await operator.edited(orderId, { quantity })
            return (await operator.moneyOf(orderId)).outstanding
          }

          // ₹1,500 at half, two more at ₹1,500, and ₹99.
          expect(await totalOf("HALFONONE", { piece: await piece(1500) }, 3)).toBe(3849)
          // Two of ₹900 and one free, and a fourth at ₹900.
          expect(await totalOf("TWOGETONE", { piece: both, quantity: 3 }, 4)).toBe(2700)
        })

        it("is shared again as the edit is confirmed, whatever became of the write after the number", async () => {
          await promotion("HALFCRASHED", percentOffPieces(50))
          const owner = await buyer()
          const lines = [{ piece: await piece(1998), quantity: 2 }]
          const { order_id } = await paidOnline(lines, owner, "HALFCRASHED")
          const { data } = await api.get(`/admin/orders/${order_id}?fields=*items`, {
            headers: admin,
          })
          await operator.pressed("/admin/order-edits", { order_id })
          // What a backend that died after Medusa's own write leaves: the number, and no discount's part.
          await orderEditUpdateItemQuantityWorkflow(container).run({
            input: { order_id, items: [{ id: data.order.items[0].id, quantity: 1 }] },
          })

          const { order_preview } = await operator.pressed(`/admin/order-edits/${order_id}/confirm`)

          expect(order_preview.total).toBe(999)
          expect((await operator.moneyOf(order_id)).outstanding).toBe(-999)
          expect((await pageOf(order_id, owner)).items).toMatchObject([{ total_paise: 99_900 }])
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

      describe("whose edit would move a piece to another GST rate", () => {
        /** Edit order opened on an order's one line: what each number sent for it answers. */
        const editOf = async (order_id: string) => {
          const { data } = await api.get(`/admin/orders/${order_id}?fields=*items`, {
            headers: admin,
          })
          const edit = `/admin/order-edits/${order_id}`
          await operator.pressed("/admin/order-edits", { order_id })
          return {
            itemId: data.order.items[0].id as string,
            number: (body: Readonly<{ quantity: number; unit_price?: number }>) =>
              operator.press(`${edit}/items/item/${data.order.items[0].id}`, body),
            confirm: () => operator.press(`${edit}/confirm`),
          }
        }
        /** The line as the open edit would leave it. */
        const lineAhead = async (orderId: string) => {
          const { data } = await api.get(`/admin/orders/${orderId}/preview`, { headers: admin })
          const [{ quantity, unit_price }] = data.order.items
          return { quantity, unit_price }
        }

        beforeEach(async () => {
          // One saree of ₹2,999 costs ₹2,599 with it, which is taxed at 5%.
          await promotion("FOURHUNDRED", {
            ...{ type: "fixed", target_type: "order", allocation: "across", value: 400 },
          })
        })

        it("refuses the number in words, and leaves the edit as it was", async () => {
          const saree = await piece(2999, "apparel_threshold")
          const { order_id } = await paidOnline([{ piece: saree }], await buyer(), "FOURHUNDRED")
          const edit = await editOf(order_id)

          const refused = await edit.number({ quantity: 2 })

          expect({ status: refused.status, said: refused.data.message }).toEqual({
            status: 400,
            said:
              `With 2 of them, each Kantha stole ${pieces} would cost ₹2,799, which is taxed at 18%. ` +
              "This order was placed with 5% GST on it, and an edit doesn't change that, so its " +
              "invoice would be wrong. Nothing was saved. Leave this piece as it was bought, and " +
              "have the shopper order the others in an order of their own.",
          })
          expect(await lineAhead(order_id)).toEqual({ quantity: 1, unit_price: 2999 })
        })

        it("refuses to confirm one that was open already, which then goes back to what was bought", async () => {
          const saree = await piece(2999, "apparel_threshold")
          const { order_id } = await paidOnline([{ piece: saree }], await buyer(), "FOURHUNDRED")
          const edit = await editOf(order_id)
          // What a backend from before this rule leaves, or one that died after Medusa's own write.
          await orderEditUpdateItemQuantityWorkflow(container).run({
            input: { order_id, items: [{ id: edit.itemId, quantity: 3 }] },
          })

          const refused = await edit.confirm()

          expect({ status: refused.status, said: refused.data.message }).toEqual({
            status: 400,
            said: expect.stringMatching(
              /^With 3 of them, .* cost ₹2,865\.67, which is taxed at 18%/
            ),
          })
          expect((await operator.moneyOf(order_id)).total).toBe(2599)
          expect((await edit.number({ quantity: 1 })).status).toBe(200)
          expect((await edit.confirm()).status).toBe(200)
          expect((await operator.moneyOf(order_id)).outstanding).toBe(0)
        })

        it("puts one that was confirmed so before back to what was bought, and no further from it", async () => {
          const saree = await piece(2999, "apparel_threshold")
          const orderId = await place.placedCod(
            ...([[{ piece: saree }], KOLKATA, await buyer(), "FOURHUNDRED"] as const)
          )
          const older = await editOf(orderId)
          await orderEditUpdateItemQuantityWorkflow(container).run({
            input: { order_id: orderId, items: [{ id: older.itemId, quantity: 3 }] },
          })
          await confirmOrderEditRequestWorkflow(container).run({ input: { order_id: orderId } })

          const edit = await editOf(orderId)

          expect((await edit.number({ quantity: 2 })).data.message).toContain("cost ₹2,799")
          expect((await edit.number({ quantity: 1 })).status).toBe(200)
          expect((await edit.confirm()).status).toBe(200)
          expect((await operator.moneyOf(orderId)).total).toBe(2599)
        })

        it("looks at a price that comes with the number too, and lets one go that stays on its side", async () => {
          const [dear, cheap] = [
            await piece(2999, "apparel_threshold"),
            await piece(2000, "apparel_threshold"),
          ]
          const owner = await buyer()
          const above = await editOf(await place.placedCod([{ piece: dear }], KOLKATA, owner))
          const belowId = await place.placedCod([{ piece: cheap }], KOLKATA, owner)
          const below = await editOf(belowId)

          expect((await above.number({ quantity: 2, unit_price: 2500 })).data.message).toMatch(
            /cost ₹2,500, which is taxed at 5%\. This order was placed with 18% GST/
          )
          expect((await above.number({ quantity: 2, unit_price: 2700 })).status).toBe(200)
          expect((await below.number({ quantity: 3 })).status).toBe(200)
          expect((await below.confirm()).status).toBe(200)
          expect((await operator.moneyOf(belowId)).total).toBe(6000)
        })
      })

      it("keeps its prices in an edit, a return, a claim and an exchange: none has its promotions worked out again", async () => {
        const { order_id } = await paidOnline([{ piece: await piece(1500) }], await buyer())
        for (const [path, body] of [
          ["/admin/order-edits", {}],
          ["/admin/returns", {}],
          ["/admin/claims", { type: "refund" }],
          ["/admin/exchanges", {}],
        ] as const) {
          const opened = await operator.pressed(path, { order_id, ...body })
          const { data } = await api.get(`/admin/orders/${order_id}/preview`, { headers: admin })
          const change = `/admin/order-changes/${data.order.order_change.id}`

          // The form's switch, as it sends it: on, and off.
          expect(await operator.press(change, { carry_over_promotions: true })).toMatchObject({
            status: 400,
            data: {
              message:
                "Nothing was saved. An order keeps the prices that it was placed at. With Carry over " +
                "promotions on, Medusa works its promotions out again, and one that has ended would " +
                "take its discount back from the shopper. Switch it off again.",
            },
          })
          expect((await operator.press(change, { carry_over_promotions: false })).status).toBe(200)
          expect((await operator.press(change, { internal_note: "Asha rang" })).status).toBe(200)

          const made = opened.return ?? opened.claim ?? opened.exchange
          const giveUp = made ? `${path}/${made.id}/request` : `${path}/${order_id}`
          await api.delete(giveUp, { headers: admin })
        }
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
