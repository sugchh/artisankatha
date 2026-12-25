import { PaymentAttemptResponse, type PaymentAttemptDTO } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, PaymentWebhookEvents } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { overrideLongestRun } from "../../src/lib/lease"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { redisClient } from "../../src/lib/redis"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { setupStore } from "../../src/scripts/setup-store"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"
import { eventsHaveRun, runLaterNow } from "../helpers/events"
import { halfMade } from "../helpers/half-made"
import { orderPlacer, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(300_000)

// An order that two runs of settle meet at (ADR 0167). The first is making it, and a write of its own
// gets no answer from the database, though it was made. The locks that settle took are renewed by nobody
// and go after two minutes, which a case brings about by taking them out of Redis. The second run then
// finds the order. Whatever becomes of the first, the shopper who paid has one order in the end, or the
// money back, and nobody reads of an order that isn't there.

const razorpay = standInRazorpay()
standInShiprocket()

const KOLKATA = "700029"
const MINUTE = 60_000
const NEWEST = { order: { created_at: "DESC" }, take: 1 } as const

type Pressed = Awaited<ReturnType<OrderPlacer["pressedPay"]>>
/** A service whose write a case holds up. */
type Service = Readonly<Record<string, (...args: any[]) => Promise<unknown>>>

medusaIntegrationTestRunner({
  moduleName: "order-taken-over",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("the order of a payment attempt", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let storefront: Record<string, string>
      let fixture: CatalogFixture
      let placer: OrderPlacer
      let sentry: ReturnType<typeof recordSentry>
      let restoreClock: () => void = () => {}
      let offset = 0
      let made = 0

      const advance = (ms: number) => {
        offset += ms
      }
      /** A piece of which there is one, new for each case. */
      const onlyOne = (): Promise<CreatedPiece> => {
        made += 1
        return createPiece(container, fixture, {
          ...{ handle: `taken-${made}`, title: `Kantha Stole ${made}`, price: 1499, stocked: 1 },
          sku: `KANTHA-STO-${String(made).padStart(3, "0")}`,
        })
      }
      const account = () => accountHolder(api, storefront)
      const pressedPay = async (piece: CreatedPiece) =>
        placer.pressedPay([{ piece }], KOLKATA, await account())

      const row = async (id: string) => (await checkout.listPaymentAttempts({ id }))[0]!
      const confirm = async ({ as, started }: Pressed): Promise<PaymentAttemptDTO> =>
        PaymentAttemptResponse.parse(
          (await api.post(`/store/payment-attempts/${started.attempt_id}/confirm`, {}, as)).data
        )

      /** The orders of Your orders, by their ids. */
      const ordersOf = async ({ as }: Pick<Pressed, "as">): Promise<string[]> =>
        (await api.get("/store/customers/me/orders", as)).data.orders.map(
          ({ id }: { id: string }) => id
        )
      /** What the reservations of an order's pieces come to. */
      const reservedOf = async (orderId: string): Promise<number> => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["items.id"],
          filters: { id: orderId },
        })
        const line_item_id = (data[0]?.items ?? []).map((item: { id: string } | null) => item!.id)
        const held = await container
          .resolve(Modules.INVENTORY)
          .listReservationItems({ line_item_id })
        return held.reduce((sum, { quantity }) => sum + Number(quantity), 0)
      }
      const givenBack = ({ started }: Pressed) =>
        razorpay.refundsOf(started.razorpay.order_id).map(({ amount }) => amount)
      const told = async (attemptId: string) =>
        (await sentry.reported(attemptId)).map(({ label, value }) => `${label}: ${value}`)

      /** One run of the job, and what it did for this attempt. */
      const visit = async (id: string) =>
        (await reconcilePaymentAttempts(container)).filter(({ attempt_id }) => attempt_id === id)

      /**
       * The next write of this kind is made, and its answer is held back until `comeBack`, which has it
       * come as an error, as from a connection that breaks in the end.
       */
      function silentWrite(service: unknown, method: string) {
        const target = service as Service
        const write = target[method]!.bind(target)
        let comeBack: (error: Error) => void = () => {}
        const answer = new Promise<Error>((resolve) => (comeBack = resolve))
        let written: () => void = () => {}
        const isWritten = new Promise<void>((resolve) => (written = resolve))
        const spy = jest.spyOn(target, method).mockImplementationOnce(async (...args) => {
          await write(...args)
          written()
          throw await answer
        })
        return { isWritten, comeBack, restore: () => spy.mockRestore() }
      }

      /** The two locks that settle took, once their two minutes are over. */
      async function lapse({ cartId, started }: Pressed): Promise<void> {
        const redis = redisClient()
        const [attemptLock] = await redis.keys(`*payment-attempt:${started.attempt_id}`)
        const prefix = attemptLock!.slice(0, attemptLock!.indexOf("payment-attempt:"))
        expect(await redis.del(attemptLock!, `${prefix}${cartId}`)).toBe(2)
      }

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        sentry = recordSentry()
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        fixture = await catalogFixture(container)
      })
      beforeEach(() => {
        offset = 0
      })
      afterEach(() => eventsHaveRun())
      afterAll(async () => {
        restoreClock()
        await sentry.close()
      })

      describe("while a run is making it", () => {
        /** Long enough for all that comes before the write that gets no answer. */
        const LONGEST_RUN_MS = 10_000
        const LOST = "Connection terminated unexpectedly"
        /** As long as Medusa takes to undo an order. */
        const undoing = () => new Promise((resolve) => setTimeout(resolve, 3_000))
        const reservation = () =>
          silentWrite(container.resolve(Modules.INVENTORY), "createReservationItems")

        it.each([
          ["its reservation", reservation],
          [
            "a link",
            () => silentWrite(container.resolve(ContainerRegistrationKeys.LINK), "create"),
          ],
        ])(
          "is nobody else's until that run is given up, and stands though the answer to %s comes after all",
          async (_what, silent) => {
            const pressed = await pressedPay(await onlyOne())
            razorpay.pay({ order_id: pressed.started.razorpay.order_id })
            const write = silent()
            const restore = overrideLongestRun(LONGEST_RUN_MS)
            const first = confirm(pressed).catch(() => null)
            await write.isWritten
            await lapse(pressed)

            const second = await confirm(pressed)
            expect(second.status).toBe("converted")
            await Promise.race([first, undoing()])
            write.comeBack(new Error(LOST))
            await Promise.all([first, undoing()])
            restore()
            write.restore()

            expect(await reservedOf(second.order!.id)).toBe(1)
            expect(givenBack(pressed)).toEqual([])
            expect(await confirm(pressed)).toEqual(second)
            // The first never came to the payment. Razorpay's event records it, as after a crash.
            const { body, headers } = razorpay.deliver("order.paid")
            await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
            await runLaterNow(container, PaymentWebhookEvents.WebhookReceived)
            expect(await ordersOf(pressed)).toEqual([second.order!.id])
            expect(givenBack(pressed)).toEqual([])
          }
        )

        it("is finished by the job in cash, whose request was given up", async () => {
          const owner = await account()
          const write = reservation()
          const restore = overrideLongestRun(LONGEST_RUN_MS)
          const placed = placer.placedCod([{ piece: await onlyOne() }], KOLKATA, owner)
          await expect(placed).rejects.toMatchObject({ response: { status: 500 } })
          restore()
          const [attempt] = await checkout.listPaymentAttempts({ provider: "cod" }, NEWEST)
          advance(3 * MINUTE)
          await visit(attempt!.id)
          write.comeBack(new Error(LOST))
          await undoing()
          write.restore()

          const { status, order_id } = await row(attempt!.id)
          expect(status).toBe("converted")
          expect(await reservedOf(order_id!)).toBe(1)
        })
      })

      // The net under it. Medusa can make the order without settle, on Razorpay's word, and what it undoes
      // then nobody holds up. So an attempt that says it became an order is held against the orders.
      describe("that isn't there, though the attempt became one", () => {
        /** Leaves of an order what Medusa leaves that has undone it before its payment. */
        async function undone(orderId: string): Promise<void> {
          const without = halfMade(container, dbConnection)
          await without.unpaid(orderId)
          await without.withCartOpen(orderId)
          await without.unreserved(orderId)
          await without.withoutPaymentLink(orderId)
          await without.withoutCart(orderId)
          await container.resolve(Modules.ORDER).deleteOrders([orderId])
        }
        const GONE = /^order_gone: The order that this attempt became isn't there any more/

        it("is made again at the job's next run, and the operator is told once", async () => {
          const pressed = await pressedPay(await onlyOne())
          razorpay.pay({ order_id: pressed.started.razorpay.order_id })
          const before = await confirm(pressed)
          await undone(before.order!.id)
          advance(3 * MINUTE)

          expect(await visit(pressed.started.attempt_id)).toHaveLength(1)

          const after = await confirm(pressed)
          expect(after.status).toBe("converted")
          expect(after.order!.id).not.toBe(before.order!.id)
          expect(await ordersOf(pressed)).toEqual([after.order!.id])
          expect(await reservedOf(after.order!.id)).toBe(1)
          expect(givenBack(pressed)).toEqual([])
          expect(await told(pressed.started.attempt_id)).toEqual([expect.stringMatching(GONE)])
          expect(await visit(pressed.started.attempt_id)).toEqual([])
        })

        it("is made again as its shopper's page asks, long after its hold was over", async () => {
          const pressed = await pressedPay(await onlyOne())
          razorpay.pay({ order_id: pressed.started.razorpay.order_id })
          const before = await confirm(pressed)
          await undone(before.order!.id)
          advance(120 * MINUTE)

          const after = await confirm(pressed)
          expect(after).toMatchObject({ status: "converted", late: true })
          expect(await ordersOf(pressed)).toEqual([after.order!.id])
        })

        it("has its money go back when the piece was sold meanwhile", async () => {
          const piece = await onlyOne()
          const pressed = await pressedPay(piece)
          razorpay.pay({ order_id: pressed.started.razorpay.order_id })
          const { order } = await confirm(pressed)
          await undone(order!.id)
          advance(20 * MINUTE)
          await placer.placedCod([{ piece }], KOLKATA, await account())

          await visit(pressed.started.attempt_id)

          expect(await row(pressed.started.attempt_id)).toMatchObject({
            ...{ status: "refund_pending", order_id: null, refund_receipt: expect.any(String) },
          })
          expect(givenBack(pressed)).toEqual([159800])
          expect(await ordersOf(pressed)).toEqual([])
        })

        it("is made again in cash too, since its shopper read that it was placed", async () => {
          const owner = await account()
          const orderId = await placer.placedCod([{ piece: await onlyOne() }], KOLKATA, owner)
          const [attempt] = await checkout.listPaymentAttempts({ order_id: orderId })
          await undone(orderId)
          advance(3 * MINUTE)

          await visit(attempt!.id)

          const { status, order_id } = await row(attempt!.id)
          expect(status).toBe("converted")
          expect(order_id).not.toBe(orderId)
          expect(await ordersOf({ as: { headers: { ...storefront, ...owner } } })).toEqual([
            order_id,
          ])
          expect(await told(attempt!.id)).toEqual([expect.stringMatching(GONE)])
        })

        it("is none that the operator cancelled and hid, nor one that is as it was", async () => {
          const pressed = await pressedPay(await onlyOne())
          razorpay.pay({ order_id: pressed.started.razorpay.order_id })
          const { order } = await confirm(pressed)
          advance(3 * MINUTE)
          expect(await visit(pressed.started.attempt_id)).toEqual([])
          const orders = container.resolve(Modules.ORDER)
          await orders.cancel(order!.id)
          await orders.softDeleteOrders([order!.id])
          expect(await visit(pressed.started.attempt_id)).toEqual([])
          expect(await told(pressed.started.attempt_id)).toEqual([])
        })
      })
    })
  },
})
