import {
  CLIENT_IP_HEADER,
  TURNSTILE_TOKEN_HEADER,
  toPaise,
  type ProductDetailsInput,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { runSetupStore } from "../../src/scripts/setup-store"
import { openBagWorkflow } from "../../src/workflows/checkout/open-bag"
import { startPaymentAttemptWorkflow } from "../../src/workflows/checkout/start-payment-attempt"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { holdLock } from "../helpers/locks"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// A bag that waited (ADRs 0083 and 0173), on the booted backend: what Pay and Place order do with one
// whose prices moved since it was filled, or whose piece the operator took off the shop. Medusa keeps on
// each line the price it was put in the bag at.

const KOLKATA = "700029"
const GONE =
  "A piece in your bag is no longer available. Go back to your bag to take it out, then order the rest."
/** The two ways to pay, each of which starts on the one route. */
const WAYS = ["razorpay", "cod"] as const

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "old-bag",
  testSuite: ({ api, getContainer }) => {
    describe("a bag that waited", () => {
      let container: MedusaContainer
      let admin: Record<string, string>
      let storefront: Record<string, string>
      let fixture: CatalogFixture
      let regionId: string
      let place: OrderPlacer
      let operator: ReturnType<typeof operatorOf>
      let restoreClock: () => void
      /** How far ahead of the wall clock the store is, in milliseconds. */
      let later = 0
      let pieces = 0

      const piece = async (price: number, details: Partial<ProductDetailsInput> = {}) => {
        pieces += 1
        return createPiece(container, fixture, {
          handle: `waiting-piece-${pieces}`,
          title: `Kantha stole ${pieces}`,
          sku: `KANTHA-OLD-${String(pieces).padStart(3, "0")}`,
          ...{ price, stocked: 10, details },
        })
      }
      /** The operator gives a piece another price in Admin. */
      const priced = (one: CreatedPiece, amount: number) =>
        operator.pressed(`/admin/products/${one.product_id}/variants/${one.variant_id}`, {
          prices: [{ currency_code: "inr", amount }],
        })

      /** A price list with one piece in it, for every shopper or for some; answers what ends it. */
      const onSale = async (
        { variant_id }: CreatedPiece,
        amount: number,
        rules?: Readonly<Record<string, string[]>>
      ) => {
        const { price_list } = await operator.pressed("/admin/price-lists", {
          ...{ title: "Puja sale", description: "Pieces of the season", type: "sale" },
          ...{ status: "active", rules },
          prices: [{ currency_code: "inr", amount, variant_id }],
        })
        return () => api.delete(`/admin/price-lists/${price_list.id}`, { headers: admin })
      }
      /** An account that the operator put in a group. */
      const friend = async (groupId: string) => {
        const owner = await accountHolder(api, storefront)
        const { data } = await api.get("/store/customers/me", {
          headers: { ...storefront, ...owner },
        })
        const add = { add: [data.customer.id] }
        await operator.pressed(`/admin/customer-groups/${groupId}/customers`, add)
        return owner
      }
      const cartModule = () => container.resolve(Modules.CART)

      type Bag = Awaited<ReturnType<OrderPlacer["deliveredBag"]>>
      const bagOf = async (...lines: Parameters<OrderPlacer["deliveredBag"]>[0]) =>
        place.deliveredBag(lines, KOLKATA, await accountHolder(api, storefront))
      /** Pay or Place order pressed for a bag with the total, in rupees, that its page shows. */
      const press = async ({ cartId, as }: Bag, provider: (typeof WAYS)[number], total: number) => {
        const from = { [CLIENT_IP_HEADER]: clientIp(), [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN }
        const { status, data } = await api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider, total_paise: toPaise(total) },
          { headers: { ...as.headers, ...from }, validateStatus: () => true }
        )
        return { status, data, code: data?.code as string | undefined }
      }
      /** A write of the storefront's to the bag, whatever it answers. */
      const written = async ({ cartId, as }: Bag, path: string, body: object) => {
        const config = { ...as, validateStatus: () => true }
        const { status, data } = await api.post(`/store/carts/${cartId}${path}`, body, config)
        return { status, code: data?.code as string | undefined, message: data?.message }
      }
      /** What the bag comes to, as its page reads it. */
      const totalOf = async ({ cartId, as }: Bag): Promise<number> =>
        (await api.get(`/store/carts/${cartId}?fields=total`, as)).data.cart.total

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
        regionId = regions[0]!.id
        place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        fixture = await catalogFixture(container)
      })

      beforeEach(() => razorpay.reset())

      // The emails and the alert of an order, before the runner takes the database away.
      afterEach(() => eventsHaveRun())

      afterAll(() => restoreClock())

      /** The payment attempts of a bag, each of which held its pieces. */
      const attemptsOf = ({ cartId }: Bag) =>
        container
          .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
          .listPaymentAttempts({ cart_id: cartId })

      /** The operator takes a piece off the shop, each way that Admin has. */
      const takenOff = {
        unpublished: ({ product_id }: CreatedPiece) =>
          operator.pressed(`/admin/products/${product_id}`, { status: "draft" }),
        "out of the shop's channel": ({ product_id }: CreatedPiece) =>
          operator.pressed(`/admin/sales-channels/${fixture.storefront_channel_id}/products`, {
            remove: [product_id],
          }),
        deleted: ({ product_id }: CreatedPiece) =>
          api.delete(`/admin/products/${product_id}`, { headers: admin }),
        "without its variant": ({ product_id, variant_id }: CreatedPiece) =>
          api.delete(`/admin/products/${product_id}/variants/${variant_id}`, { headers: admin }),
        "without a price": ({ product_id, variant_id }: CreatedPiece) =>
          operator.pressed(`/admin/products/${product_id}/variants/${variant_id}`, { prices: [] }),
      } as const
      const EVERY_WAY_OFF = Object.keys(takenOff) as (keyof typeof takenOff)[]

      /** The first second of the payments that Razorpay made after the hold was over. */
      const AFTER = 11 * 60_000
      /** Pay pressed for one piece, which the operator then changes, and what became of the payment. */
      const paidFor = async (
        change: (one: CreatedPiece) => Promise<unknown>,
        when: "in the hold" | "in the hold, heard of late" | "after the hold"
      ) => {
        const one = await piece(999)
        const owner = await accountHolder(api, storefront)
        const paying = await place.pressedPay([{ piece: one }], KOLKATA, owner)
        await change(one)
        const inTime = razorpay.now()
        razorpay.asked.length = 0
        later = when === "in the hold" ? 0 : AFTER
        try {
          const { confirmed } = await paying.pay(when === "after the hold" ? {} : inTime)
          const refunds = razorpay.asked.filter(({ call }) => call.startsWith("POST /payments/"))
          const [attempt] = await attemptsOf(paying)
          return {
            ...{ order: Boolean(confirmed.order), why: confirmed.refund_reason ?? null },
            ...{ amount: confirmed.amount_paise, late: attempt!.late },
            back: refunds.map(({ body }) => body.amount),
          }
        } finally {
          later = 0
        }
      }
      const ORDERED = { order: true, why: null, amount: 109_800, back: [] }
      const givenBack = (why: string) => ({
        ...{ order: false, why, amount: 109_800, back: [109_800], late: false },
      })

      describe("while its prices moved", () => {
        it("is refused once with today's total, dearer or cheaper, online and in cash, and the next press goes through at it", async () => {
          for (const [then, now] of [
            [799, 1499],
            [1499, 799],
          ] as const) {
            for (const provider of WAYS) {
              const one = await piece(then)
              const bag = await bagOf({ piece: one })
              expect(bag.total).toBe(then + 99)
              await priced(one, now)

              const refused = await press(bag, provider, bag.total)
              const shown = await totalOf(bag)
              const taken = await press(bag, provider, now + 99)

              expect({
                ...{ provider, status: refused.status, code: refused.code, shown },
                ...{ then: taken.status, amount: taken.data.amount_paise },
              }).toEqual({
                ...{ provider, status: 409, code: "total_changed", shown: now + 99 },
                ...{ then: 200, amount: toPaise(now + 99) },
              })
            }
          }
        })
      })

      describe("from a sale that ended", () => {
        it("pays the full price for each line, though two are of one piece, with the GST, the discount and the delivery that go with it", async () => {
          await operator.pressed("/admin/promotions", {
            ...{ code: "TENTH", type: "standard", status: "active", is_automatic: false },
            is_tax_inclusive: true,
            application_method: {
              ...{ type: "percentage", target_type: "items", allocation: "each" },
              ...{ max_quantity: 1000, value: 10, currency_code: "inr" },
            },
          })
          const one = await piece(3200, { gst_rate_class: "apparel_threshold" })
          const ended = await onSale(one, 799)
          const owner = await accountHolder(api, storefront)
          const bag = await place.deliveredBag([{ piece: one }], KOLKATA, owner, "TENTH")
          // Medusa puts another of a piece on the line that has it. Two lines of one piece are from before that.
          const [line] = await cartModule().listLineItems({ cart_id: bag.cartId })
          const { id: _id, ...second } = JSON.parse(JSON.stringify(line))
          await cartModule().addLineItems(bag.cartId, [second])
          await written(bag, "/promotions", { promo_codes: ["TENTH"] })
          // Twice ₹719.10, and ₹99 for the delivery, which is free from ₹1,500.
          expect(await totalOf(bag)).toBe(1537.2)

          await ended()
          const refused = await press(bag, "razorpay", 1537.2)

          // Twice ₹2,880.
          expect({ code: refused.code, total: await totalOf(bag) }).toEqual({
            ...{ code: "total_changed", total: 5760 },
          })
          const { data: started } = await press(bag, "razorpay", 5760)
          razorpay.pay({ order_id: started.razorpay.order_id })
          const { data: confirmed } = await api.post(
            `/store/payment-attempts/${started.attempt_id}/confirm`,
            {},
            bag.as
          )
          const fields = "total,items.unit_price,items.tax_lines.rate"
          const { data } = await api.get(`/admin/orders/${confirmed.order.id}?fields=${fields}`, {
            headers: admin,
          })
          // Dearer than ₹2,500 a piece, so at 18%: half to the state and half to the centre.
          expect(data.order).toMatchObject({
            total: 5760,
            items: [
              { unit_price: 3200, tax_lines: [{ rate: 9 }, { rate: 9 }] },
              { unit_price: 3200, tax_lines: [{ rate: 9 }, { rate: 9 }] },
            ],
          })
        })

        it("and whose promotion ended too, is refused once with one new total, online and in cash, and the next press makes the order at it", async () => {
          for (const provider of WAYS) {
            const code = `BOTH${provider.toUpperCase()}`
            const { promotion } = await operator.pressed("/admin/promotions", {
              ...{ code, type: "standard", status: "active", is_automatic: false },
              is_tax_inclusive: true,
              application_method: {
                ...{ type: "percentage", target_type: "items", allocation: "each" },
                ...{ max_quantity: 1000, value: 12.5, currency_code: "inr" },
              },
            })
            const one = await piece(1399)
            const ended = await onSale(one, 799)
            const owner = await accountHolder(api, storefront)
            const bag = await place.deliveredBag([{ piece: one }], KOLKATA, owner, code)
            // ₹699.125, and ₹99 for the delivery.
            expect(bag.total).toBe(798.125)
            await ended()
            await operator.pressed(`/admin/promotions/${promotion.id}`, { status: "inactive" })

            const refused = await press(bag, provider, bag.total)
            const shown = await totalOf(bag)
            const taken = await press(bag, provider, 1498)
            if (provider === "razorpay") {
              razorpay.pay({ order_id: taken.data.razorpay.order_id })
              const path = `/store/payment-attempts/${taken.data.attempt_id}/confirm`
              taken.data = (await api.post(path, {}, bag.as)).data
            }

            expect({ code: refused.code, shown, held: (await attemptsOf(bag)).length }).toEqual({
              ...{ code: "total_changed", shown: 1498, held: 1 },
            })
            expect(taken.data).toMatchObject({
              ...{ status: "converted", amount_paise: 149_800, order: { id: expect.any(String) } },
            })
          }
        })

        it("is refused twice when two tabs press at once, never at two totals", async () => {
          const one = await piece(1499)
          const ended = await onSale(one, 799)
          const bag = await bagOf({ piece: one })
          await ended()

          const both = await Promise.all([press(bag, "cod", 898), press(bag, "razorpay", 898)])

          expect(both.map(({ code }) => code)).toEqual(["total_changed", "total_changed"])
          expect(await attemptsOf(bag)).toEqual([])
          expect(await press(bag, "cod", 1598)).toMatchObject({
            ...{ status: 200, data: { amount_paise: 159_800, status: "converted" } },
          })
        })

        it("keeps every price as it was when bringing it to date fails on the way, and is brought to date by the next press", async () => {
          const [one, two] = [await piece(1499), await piece(1499)]
          const ends = [await onSale(one, 799), await onSale(two, 799)]
          const bag = await bagOf({ piece: one }, { piece: two })
          for (const ended of ends) await ended()
          const fails = jest
            .spyOn(cartModule(), "setLineItemTaxLines")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))

          const failed = await press(bag, "cod", bag.total)
          fails.mockRestore()

          expect({ status: failed.status, total: await totalOf(bag) }).toEqual({
            ...{ status: 500, total: bag.total },
          })
          expect(await attemptsOf(bag)).toEqual([])
          expect((await press(bag, "cod", bag.total)).code).toBe("total_changed")
          expect(await totalOf(bag)).toBe(2998)
        })
      })

      describe("that Pay was pressed for", () => {
        it("answers another press with the same attempt while its hold runs, and says the new total once it is over", async () => {
          const one = await piece(999)
          const owner = await accountHolder(api, storefront)
          const paying = await place.pressedPay([{ piece: one }], KOLKATA, owner)
          await priced(one, 1499)

          const again = await press(paying, "razorpay", 1098)
          expect(again).toMatchObject({
            ...{ status: 200, data: { attempt_id: paying.started.attempt_id } },
          })
          expect(await totalOf(paying)).toBe(1098)

          later = AFTER
          expect((await press(paying, "razorpay", 1098)).code).toBe("total_changed")
          expect(await press(paying, "razorpay", 1598)).toMatchObject({
            ...{ status: 200, data: { amount_paise: 159_800 } },
          })
          later = 0
        })

        it("in cash is refused with today's total when its order wasn't made and its promotion ended meanwhile", async () => {
          const { promotion } = await operator.pressed("/admin/promotions", {
            ...{ code: "INCASH", type: "standard", status: "active", is_automatic: false },
            is_tax_inclusive: true,
            application_method: {
              ...{ type: "percentage", target_type: "items", allocation: "each" },
              ...{ max_quantity: 1000, value: 10, currency_code: "inr" },
            },
          })
          const one = await piece(999)
          const owner = await accountHolder(api, storefront)
          const bag = await place.deliveredBag([{ piece: one }], KOLKATA, owner, "INCASH")
          // What a backend that died between the hold and the order leaves: ₹899.10 and ₹99, held.
          await startPaymentAttemptWorkflow(container).run({
            input: { cart_id: bag.cartId, provider: "cod", total_paise: 99_810 },
          })
          await operator.pressed(`/admin/promotions/${promotion.id}`, { status: "inactive" })
          await priced(one, 1299)

          expect((await press(bag, "cod", 998.1)).code).toBe("total_changed")
          expect(await totalOf(bag)).toBe(1398)
          expect(await press(bag, "cod", 1398)).toMatchObject({
            ...{ status: 200, data: { status: "converted", amount_paise: 139_800 } },
          })
        })

        it("makes the order at the price it was asked when it was paid in the hold, whatever the price is by then", async () => {
          for (const amount of [1499, 799]) {
            const changed = (one: CreatedPiece) => priced(one, amount)
            expect(await paidFor(changed, "in the hold")).toEqual({ ...ORDERED, late: false })
            expect(await paidFor(changed, "in the hold, heard of late")).toEqual({
              ...ORDERED,
              late: true,
            })
          }
        })

        it("gives a payment back that came after the hold when the piece is dearer by then, and makes the order when it isn't", async () => {
          expect(await paidFor((one) => priced(one, 1499), "after the hold")).toEqual(
            givenBack("order_not_made")
          )
          for (const amount of [999, 799]) {
            expect(await paidFor((one) => priced(one, amount), "after the hold")).toEqual({
              ...ORDERED,
              late: true,
            })
          }
          // A price that only the shopper's group has is theirs still.
          const { customer_group } = await operator.pressed("/admin/customer-groups", {
            name: "Friends of the stall",
          })
          const one = await piece(1499)
          await onSale(one, 799, { "customer.groups.id": [customer_group.id] })
          const paying = await place.pressedPay(
            [{ piece: one }],
            KOLKATA,
            await friend(customer_group.id)
          )
          expect(paying.total).toBe(898)
          later = AFTER
          expect((await paying.pay()).confirmed.status).toBe("converted")
          later = 0
        })
      })

      describe("as its page opens", () => {
        /** The storefront's ask as /bag or /checkout opens: the bag, brought to today's prices. */
        const opened = async ({ cartId, as }: Bag) => {
          const path = `/store/carts/${cartId}/today?fields=total,items.id,items.unit_price`
          const { status, data } = await api.post(path, {}, { ...as, validateStatus: () => true })
          return { status, total: data?.cart?.total, items: data?.cart?.items }
        }
        const tenPercentOff = (code: string, is_automatic = false) =>
          operator.pressed("/admin/promotions", {
            ...{ code, type: "standard", status: "active", is_automatic, is_tax_inclusive: true },
            application_method: {
              ...{ type: "percentage", target_type: "items", allocation: "each" },
              ...{ max_quantity: 1000, value: 10, currency_code: "inr" },
            },
          })
        /** Every row of a bag's, with when it was written. */
        const rowsOf = async ({ cartId }: Bag) => {
          const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
          const lines = `select id from cart_line_item where cart_id = :cartId`
          const ways = `select id from cart_shipping_method where cart_id = :cartId`
          const { rows } = await pg.raw(
            `select 'cart' kind, id, updated_at::text from cart where id = :cartId
             union all select 'line', id, updated_at::text from cart_line_item where cart_id = :cartId
             union all select 'way', id, updated_at::text from cart_shipping_method where cart_id = :cartId
             union all select 'off', id, updated_at::text from cart_line_item_adjustment where item_id in (${lines})
             union all select 'gst', id, updated_at::text from cart_line_item_tax_line where item_id in (${lines})
             union all select 'way off', id, updated_at::text from cart_shipping_method_adjustment where shipping_method_id in (${ways})
             union all select 'way gst', id, updated_at::text from cart_shipping_method_tax_line where shipping_method_id in (${ways})
             order by 1, 2`,
            { cartId }
          )
          return rows as unknown[]
        }

        it("comes to today's price, dearer, cheaper or after a sale, and the first press goes through at the total it shows", async () => {
          for (const provider of WAYS) {
            for (const [then, now] of [
              [799, 1499],
              [1499, 799],
            ] as const) {
              const one = await piece(then)
              const bag = await bagOf({ piece: one })
              await priced(one, now)

              expect(await opened(bag)).toMatchObject({ status: 200, total: now + 99 })
              const taken = await press(bag, provider, now + 99)
              expect([taken.status, taken.data.amount_paise]).toEqual([200, toPaise(now + 99)])
            }
            const one = await piece(1499)
            const ended = await onSale(one, 799)
            const bag = await bagOf({ piece: one })
            await ended()
            expect(await opened(bag)).toMatchObject({ status: 200, total: 1598 })
            expect((await press(bag, provider, 1598)).status).toBe(200)
          }
        })

        it("writes nothing while nothing moved, with a promotion on it or without", async () => {
          await tenPercentOff("STANDING")
          const plain = await bagOf({ piece: await piece(999) }, { piece: await piece(1200) })
          const owner = await accountHolder(api, storefront)
          const lines = [{ piece: await piece(999), quantity: 2 }]
          const less = await place.deliveredBag(lines, KOLKATA, owner, "STANDING")
          for (const bag of [plain, less]) {
            const before = await rowsOf(bag)
            expect(await opened(bag)).toMatchObject({ status: 200, total: bag.total })
            expect(await rowsOf(bag)).toEqual(before)
          }
        })

        it("loses a promotion that ended, and has one that began for every bag", async () => {
          const { promotion } = await tenPercentOff("ENDSSOON")
          const owner = await accountHolder(api, storefront)
          const lines = [{ piece: await piece(1000) }]
          const less = await place.deliveredBag(lines, KOLKATA, owner, "ENDSSOON")
          expect(less.total).toBe(999)
          await operator.pressed(`/admin/promotions/${promotion.id}`, { status: "inactive" })
          expect(await opened(less)).toMatchObject({ total: 1099 })
          expect((await press(less, "cod", 1099)).status).toBe(200)

          const bag = await bagOf({ piece: await piece(1000) })
          const { promotion: begun } = await tenPercentOff("FORALL", true)
          expect(await opened(bag)).toMatchObject({ total: 999 })
          await api.delete(`/admin/promotions/${begun.id}`, { headers: admin })
        })

        it("keeps its price and its payment while somebody pays for it, in this tab or another", async () => {
          const one = await piece(999)
          const owner = await accountHolder(api, storefront)
          const paying = await place.pressedPay([{ piece: one }], KOLKATA, owner)
          await priced(one, 1499)
          const before = await rowsOf(paying)

          expect(await opened(paying)).toMatchObject({ status: 200, total: 1098 })
          expect(await rowsOf(paying)).toEqual(before)
          // As when Pay starts between the page's look and its write.
          await openBagWorkflow(container).run({ input: { cart_id: paying.cartId } })
          expect(await rowsOf(paying)).toEqual(before)
          expect((await paying.pay()).confirmed.status).toBe("converted")
          // It is an order by now, and stays what it was paid at.
          expect(await opened(paying)).toMatchObject({ status: 200, total: 1098 })
        })

        it("keeps them after the hold for a payment that is on its way, or while nobody can say so, and comes to today's price without one", async () => {
          for (const [what, total] of [
            ["on its way", 1098],
            ["unread", 1098],
            ["failed", 1598],
            ["none", 1598],
          ] as const) {
            const one = await piece(999)
            const owner = await accountHolder(api, storefront)
            const paying = await place.pressedPay([{ piece: one }], KOLKATA, owner)
            await priced(one, 1499)
            const order_id = paying.started.razorpay.order_id
            if (what === "on its way") razorpay.pay({ order_id, status: "created" })
            if (what === "failed") razorpay.pay({ order_id, status: "failed" })
            if (what === "unread") razorpay.outage(order_id, "down")
            later = AFTER
            const asked = await opened(paying)
            later = 0
            expect({ what, ...asked }).toMatchObject({ what, status: 200, total })
          }
        })

        it("comes to one price in two tabs that open at once", async () => {
          const one = await piece(1499)
          const ended = await onSale(one, 799)
          const bag = await bagOf({ piece: one })
          await ended()
          const both = await Promise.all([opened(bag), opened(bag)])
          expect(both).toMatchObject([{ total: 1598 }, { total: 1598 }])
        })

        it("shows the other pieces at today's price beside one that the shop took off", async () => {
          for (const way of EVERY_WAY_OFF) {
            const [gone, dearer] = [await piece(500), await piece(700)]
            const bag = await bagOf({ piece: gone }, { piece: dearer })
            await takenOff[way](gone)
            await priced(dearer, 900)
            const { status, total, items } = await opened(bag)
            const prices = items.map((item: { unit_price: number }) => item.unit_price).sort()
            // ₹500, ₹900 and ₹99 for the delivery.
            expect({ way, status, total, prices }).toEqual({
              ...{ way, status: 200, total: 1499, prices: [500, 900] },
            })
          }
        })

        it("is answered as it stands, and soon, while something else has the bag", async () => {
          const one = await piece(799)
          const bag = await bagOf({ piece: one })
          await priced(one, 1499)
          const release = await holdLock(container, bag.cartId)
          const since = Date.now()
          expect(await opened(bag)).toMatchObject({ status: 200, total: 898 })
          expect(Date.now() - since).toBeLessThan(2_500)
          await release()
          expect(await opened(bag)).toMatchObject({ status: 200, total: 1598 })
        })

        it("is nobody else's to open", async () => {
          const one = await piece(799)
          const bag = await bagOf({ piece: one })
          await priced(one, 1499)
          const stranger = { headers: { ...storefront, ...(await accountHolder(api, storefront)) } }
          for (const as of [stranger, { headers: storefront }]) {
            expect(await opened({ ...bag, as })).toEqual({
              ...{ status: 404, total: undefined, items: undefined },
            })
          }
          expect(await totalOf(bag)).toBe(898)
        })
      })

      it("says that a piece is gone once it sold out, and only that there are too few while some are left, online and in cash", async () => {
        const left = (one: CreatedPiece, stocked_quantity: number) =>
          operator.pressed(
            `/admin/inventory-items/${one.inventory_item_id}/location-levels/${fixture.warehouse_id}`,
            { stocked_quantity }
          )
        const tooFew = "We don't have that many of this piece. Try a smaller number."
        for (const provider of WAYS) {
          const one = await piece(999)
          const bag = await bagOf({ piece: one, quantity: 2 })
          for (const [stock, message] of [
            [1, tooFew],
            [0, GONE],
          ] as const) {
            await left(one, stock)
            expect(await press(bag, provider, bag.total)).toMatchObject({
              ...{ status: 400, code: "insufficient_inventory", data: { message } },
            })
          }
          expect(await attemptsOf(bag)).toEqual([])
        }
      })

      describe("with a piece that the operator took off the shop", () => {
        const REFUSED = { status: 400, code: "insufficient_inventory", message: GONE }

        it("is refused before anything is held, online and in cash, and pays for the rest once the piece is out of it", async () => {
          for (const way of EVERY_WAY_OFF) {
            for (const provider of WAYS) {
              const [gone, kept] = [await piece(999), await piece(649)]
              const bag = await bagOf({ piece: gone }, { piece: kept })
              expect(bag.total).toBe(1648)
              await takenOff[way](gone)

              const refused = await press(bag, provider, bag.total)
              const held = await attemptsOf(bag)
              const { data } = await api.get(`/store/carts/${bag.cartId}?fields=*items`, bag.as)
              const line = data.cart.items.find(
                (item: { variant_id: string }) => item.variant_id === gone.variant_id
              )
              await api.delete(`/store/carts/${bag.cartId}/line-items/${line.id}`, bag.as)
              const taken = await press(bag, provider, 748)

              expect({
                ...{ way, provider, status: refused.status, code: refused.code },
                message: refused.data.message,
                ...{ held: held.length, then: taken.status, amount: taken.data.amount_paise },
              }).toEqual({
                ...{ way, provider, ...REFUSED },
                ...{ held: 0, then: 200, amount: 74_800 },
              })
            }
          }
        })

        it("is refused in the same words where the shopper gives it another address, or signs in with it", async () => {
          for (const way of EVERY_WAY_OFF) {
            const gone = await piece(999)
            const bag = await bagOf({ piece: gone })
            const guest = await api.post(
              "/store/carts",
              { region_id: regionId, items: [{ variant_id: gone.variant_id, quantity: 1 }] },
              { headers: storefront }
            )
            await takenOff[way](gone)

            const moved = checkoutAddress({ city: "Howrah", postal_code: "711101" })
            expect({
              ...{ way, moved: await written(bag, "", { shipping_address: moved }) },
              signedIn: await written({ ...bag, cartId: guest.data.cart.id }, "/customer", {}),
            }).toEqual({ way, moved: REFUSED, signedIn: REFUSED })
          }
        })

        it("stays the shopper's who is paying for it: another press answers the same attempt, and the payment makes the order", async () => {
          for (const way of [
            "unpublished",
            "out of the shop's channel",
            "without a price",
          ] as const) {
            const gone = await piece(999)
            const owner = await accountHolder(api, storefront)
            const paying = await place.pressedPay([{ piece: gone }], KOLKATA, owner)
            await takenOff[way](gone)

            // As Pay does: the address again, then the press.
            const address = checkoutAddress({ city: "Kolkata", postal_code: KOLKATA })
            const kept = await written(paying, "", { shipping_address: address })
            const again = await press(paying, "razorpay", paying.total)
            const { confirmed } = await paying.pay()

            expect({
              ...{ way, kept: kept.status, again: again.data.attempt_id, then: confirmed.status },
              amount: confirmed.amount_paise,
            }).toEqual({
              ...{ way, kept: 200, again: paying.started.attempt_id, then: "converted" },
              amount: 109_800,
            })
          }
        })

        it("is refused to the shopper who is paying for it too once the piece is deleted, since no order can be made of it", async () => {
          for (const way of ["deleted", "without its variant"] as const) {
            const gone = await piece(999)
            const owner = await accountHolder(api, storefront)
            const paying = await place.pressedPay([{ piece: gone }], KOLKATA, owner)
            await takenOff[way](gone)

            const address = checkoutAddress({ city: "Kolkata", postal_code: KOLKATA })
            const { status, code, data } = await press(paying, "razorpay", paying.total)
            expect({
              ...{ way, pressed: { status, code, message: data.message } },
              address: await written(paying, "", { shipping_address: address }),
            }).toEqual({ way, pressed: REFUSED, address: REFUSED })
          }
        })

        it("gives a payment back that came after the hold, and at once when Medusa can make no order of a deleted piece", async () => {
          for (const way of EVERY_WAY_OFF) {
            expect({ way, ...(await paidFor(takenOff[way], "after the hold")) }).toEqual({
              way,
              ...givenBack("unavailable"),
            })
          }
          for (const way of ["deleted", "without its variant"] as const) {
            expect({ way, ...(await paidFor(takenOff[way], "in the hold")) }).toEqual({
              way,
              ...givenBack("unavailable"),
            })
          }
        })
      })
    })
  },
})
