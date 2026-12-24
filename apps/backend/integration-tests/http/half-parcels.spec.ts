import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { takeScan } from "../../src/lib/courier-scans"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { runUndoCapture } from "../../src/lib/undo-capture"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { ShiprocketError, shiprocketClient } from "../../src/modules/shiprocket/client"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CatalogFixture } from "../helpers/catalog"
import { buryTheDead, diesAt, losesTheAnswer } from "../helpers/dying"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// A parcel that a run left half made or half cancelled, since the backend died in it or the answer to
// one of its writes was lost (ADR 0192), on the booted backend. Each case has an order in cash of two of
// a piece, of which ten are on the shelf.

const HOUR = 3_600_000

const razorpay = standInRazorpay()
standInShiprocket()

/** The order's two pieces sent, on the shelf no more, and nothing kept for it. */
const SENT = { lines: [{ sent: 2, shipped: 0, delivered: 0 }], shelf: { stocked: 8, reserved: 0 } }
/** Nothing sent: the two pieces lie on the shelf, kept for the order. */
const UNSENT = {
  lines: [{ sent: 0, shipped: 0, delivered: 0 }],
  shelf: { stocked: 10, reserved: 2 },
}

medusaIntegrationTestRunner({
  moduleName: "half-parcels",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("a parcel that a run left half done", () => {
      let container: MedusaContainer
      let admin: Record<string, string>
      let fixture: CatalogFixture
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let errors: jest.SpyInstance
      let restoreClock: () => void
      let later = 0

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + later))
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        const storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const place = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin, storefront, fixture, place })
      })

      beforeEach(() => {
        later = 0
        errors.mockClear()
      })

      afterAll(async () => {
        await buryTheDead()
        restoreClock()
        errors.mockRestore()
      })

      /** What the store has reported to the operator since the case began. */
      const reports = () => errors.mock.calls.map(([line]) => String(line))

      /** An order in cash of two of a piece: ₹2,998. */
      const ordered = async (quantity = 2) => {
        const piece = await desk.piece()
        return { piece, orderId: await desk.placedCod({ lines: [{ piece, quantity }] }) }
      }
      type Ordered = Awaited<ReturnType<typeof ordered>>

      /** What the order's own lines say went, and what the shelf has of its piece. */
      const heldOf = async ({ orderId, piece }: Ordered) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["items.detail.*"],
          filters: { id: orderId },
        })
        const [level] = await container
          .resolve(Modules.INVENTORY)
          .listInventoryLevels({ inventory_item_id: piece.inventory_item_id })
        return {
          lines: data[0]!.items!.map((item: any) => ({
            sent: Number(item.detail.fulfilled_quantity),
            shipped: Number(item.detail.shipped_quantity),
            delivered: Number(item.detail.delivered_quantity),
          })),
          shelf: {
            stocked: Number(level!.stocked_quantity),
            reserved: Number(level!.reserved_quantity),
          },
        }
      }
      /** The button that Order operations shows in Admin. */
      const actionOf = async (orderId: string) => {
        const { data } = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
        return data.action as string | null
      }
      /** The order's fulfilments that stand. */
      const standing = async (orderId: string): Promise<string[]> => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["fulfillments.id", "fulfillments.canceled_at"],
          filters: { id: orderId },
        })
        return (data[0]!.fulfillments ?? []).flatMap((one: any) =>
          one && !one.canceled_at ? [one.id] : []
        )
      }
      /** Admin's Cancel on the order's fulfilment that stands. */
      const cancelParcel = async (orderId: string) => {
        const [fulfilment] = await standing(orderId)
        const any = { headers: admin, validateStatus: () => true }
        const path = `/admin/orders/${orderId}/fulfillments/${fulfilment}/cancel`
        const { status, data } = await api.post(path, {}, any)
        return { status, message: data?.message as string | undefined }
      }
      const OK = { status: 200, message: undefined }

      const service = (module: string) => container.resolve(module) as object
      const dies = (
        call: Parameters<typeof diesAt>[1],
        when: Parameters<typeof diesAt>[2],
        run: () => Promise<unknown>
      ) => diesAt({ api, database: dbConnection }, call, when, run)

      describe("by Create shipment", () => {
        it.each([
          [
            "before its fulfilment was the order's",
            ContainerRegistrationKeys.LINK,
            "create",
            "before",
          ],
          [
            "before the order says that its pieces went",
            Modules.ORDER,
            "registerFulfillment",
            "before",
          ],
          [
            "once the order says that its pieces went",
            Modules.ORDER,
            "registerFulfillment",
            "after",
          ],
          ["once the pieces left the shelf", Modules.INVENTORY, "adjustInventory", "after"],
        ] as const)(
          "which died %s, is finished by the next press: one parcel, and each piece counted once",
          async (_, module, method, when) => {
            const order = await ordered()
            const { orderId } = order
            await dies([service(module), method], when, () => desk.ship(orderId))
            // Admin offers to go on while the order says that nothing went.
            const unsent = (await heldOf(order)).lines[0]!.sent === 0
            expect(await actionOf(orderId)).toBe(unsent ? "resume" : null)

            expect(await desk.ship(orderId)).toEqual(OK)
            expect(await actionOf(orderId)).toBeNull()
            expect(await heldOf(order)).toEqual(SENT)
            expect(await standing(orderId)).toHaveLength(1)
            expect(await desk.parcelsOf(orderId)).toEqual([
              expect.stringMatching(/^AK-\d+ COD 2998 NEW$/),
            ])
            // And one more changes nothing.
            expect(await desk.ship(orderId)).toEqual(OK)
            expect(await heldOf(order)).toEqual(SENT)
          }
        )

        it("which died before the order said that its pieces went, is finished by the courier's scans, and its cash is recorded", async () => {
          const order = await ordered()
          const { orderId } = order
          await dies([service(Modules.ORDER), "registerFulfillment"], "before", () =>
            desk.ship(orderId)
          )
          const [row] = await desk.shipmentsOf(orderId)
          await desk.scanned(row!.awb!, "PICKED UP")
          expect(await heldOf(order)).toEqual({
            ...SENT,
            lines: [{ sent: 2, shipped: 2, delivered: 0 }],
          })
          await desk.scanned(row!.awb!, "DELIVERED")
          expect(await heldOf(order)).toEqual({
            ...SENT,
            lines: [{ sent: 2, shipped: 2, delivered: 2 }],
          })
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ total: 2998, outstanding: 0, recorded: ["capture 2998"] },
          })
          expect(reports()).toEqual([])
        })

        it("which died before the order said that its pieces went, and which the courier brought back, is received whole", async () => {
          const order = await ordered()
          const { orderId } = order
          await dies([service(Modules.ORDER), "registerFulfillment"], "before", () =>
            desk.ship(orderId)
          )
          const [row] = await desk.shipmentsOf(orderId)
          await desk.scanned(row!.awb!, "RTO DELIVERED")
          expect(await heldOf(order)).toEqual(SENT)
          const widget = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
          expect(widget.data).toMatchObject({ action: null, came_back: { pieces: 2 } })

          const { return_id } = await operator.pressed(`/admin/orders/${orderId}/parcel-return`)
          const receive = `/admin/returns/${return_id}/receive`
          const [line] = (await operator.pressed(receive)).order.items
          await operator.pressed(`${receive}-items`, { items: [{ id: line.id, quantity: 2 }] })
          await operator.pressed(`${receive}/confirm`)
          await eventsHaveRun()
          expect((await heldOf(order)).shelf).toEqual({ stocked: 10, reserved: 0 })
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 2998 cod",
            "credit_note issued 2998 rto",
          ])
          expect(await operator.moneyOf(orderId)).toMatchObject({ outstanding: 0, recorded: [] })
        })

        it("which died before the order said that its pieces went, is finished by Mark as shipped and never by Mark as delivered, and a delivery that undo-capture took back is recorded once", async () => {
          const order = await ordered()
          const { orderId } = order
          await dies([service(Modules.ORDER), "registerFulfillment"], "before", () =>
            desk.ship(orderId)
          )
          const [fulfilment] = await standing(orderId)
          const parcel = `/admin/orders/${orderId}/fulfillments/${fulfilment}`
          expect(await operator.press(`${parcel}/mark-as-delivered`)).toMatchObject({
            status: 400,
            data: { message: expect.stringContaining("This parcel hasn't left yet") },
          })
          expect(await heldOf(order)).toEqual(UNSENT)

          const { data } = await api.get(`/admin/orders/${orderId}?fields=items.id`, {
            headers: admin,
          })
          const items = [{ id: data.order.items[0].id, quantity: 2 }]
          await operator.pressed(`${parcel}/shipments`, { items, labels: [] })
          const onItsWay = { ...SENT, lines: [{ sent: 2, shipped: 2, delivered: 0 }] }
          expect(await heldOf(order)).toEqual(onItsWay)

          const arrived = { ...SENT, lines: [{ sent: 2, shipped: 2, delivered: 2 }] }
          await operator.pressed(`${parcel}/mark-as-delivered`)
          await eventsHaveRun()
          expect(await heldOf(order)).toEqual(arrived)
          expect((await operator.moneyOf(orderId)).recorded).toEqual(["capture 2998"])

          await runUndoCapture(container, orderId)
          expect(await heldOf(order)).toEqual(onItsWay)
          expect((await operator.moneyOf(orderId)).recorded).toEqual([])

          const [row] = await desk.shipmentsOf(orderId)
          for (let scan = 0; scan < 2; scan += 1) {
            await desk.scanned(row!.awb!, "DELIVERED")
            await eventsHaveRun()
            expect(await heldOf(order)).toEqual(arrived)
            expect(await operator.moneyOf(orderId)).toMatchObject({
              ...{ total: 2998, outstanding: 0, recorded: ["capture 2998"] },
            })
          }
        })

        it("which lost the answer to one of its writes, has its parcel all the same, and books no second courier", async () => {
          for (const [module, method] of [
            [Modules.ORDER, "registerFulfillment"],
            [Modules.INVENTORY, "adjustInventory"],
          ] as const) {
            const order = await ordered()
            const { orderId } = order
            const restore = losesTheAnswer(service(module), method)
            expect(await desk.ship(orderId)).toEqual(OK)
            restore()
            expect(await heldOf(order)).toEqual(SENT)
            expect(await desk.parcelsOf(orderId)).toEqual([
              expect.stringMatching(/^AK-\d+ COD 2998 NEW$/),
            ])
          }
        })

        it("which died before the order said that its pieces went, can be cancelled, and booked again", async () => {
          const order = await ordered()
          const { orderId } = order
          await dies([service(Modules.ORDER), "registerFulfillment"], "before", () =>
            desk.ship(orderId)
          )
          expect(await cancelParcel(orderId)).toEqual(OK)
          expect(await standing(orderId)).toEqual([])
          expect(await heldOf(order)).toEqual(UNSENT)

          const { reference } = await desk.shipped(orderId)
          expect(await heldOf(order)).toEqual(SENT)
          expect(await desk.parcelsOf(orderId)).toEqual([
            expect.stringMatching(/^AK-\d+ COD 2998 CANCELED$/),
            `${reference} COD 2998 NEW`,
          ])
        })

        it("which died before the order said that its pieces went, stops Cancel order before any money goes, and the order's pieces are free once both are cancelled", async () => {
          const piece = await desk.piece()
          const orderId = await desk.placedPrepaid({ lines: [{ piece, quantity: 2 }] })
          const order = { piece, orderId }
          const cancel = () => operator.press(`/admin/orders/${orderId}/cancel`)
          const givenBack = () =>
            razorpay.refundsOf(desk.razorpayOrderOf(orderId)).map(({ amount }) => amount / 100)
          await dies([service(Modules.ORDER), "registerFulfillment"], "before", () =>
            desk.ship(orderId)
          )
          expect(await cancel()).toMatchObject({
            status: 400,
            data: { message: expect.stringMatching(/^All fulfillments must be canceled/) },
          })
          expect({ ...(await heldOf(order)), back: givenBack() }).toEqual({ ...UNSENT, back: [] })

          expect(await cancelParcel(orderId)).toEqual(OK)
          expect((await cancel()).status).toBe(200)
          const FREE = { ...UNSENT, shelf: { stocked: 10, reserved: 0 } }
          expect({ ...(await heldOf(order)), back: givenBack() }).toEqual({ ...FREE, back: [2998] })
          // Nor does the job, or another press, reserve them again or count them twice.
          await runFollowUpJob(container)
          expect((await desk.ship(orderId)).status).toBe(400)
          expect({ ...(await heldOf(order)), back: givenBack() }).toEqual({ ...FREE, back: [2998] })
        })

        it("which died before the order said that its pieces went, waits for the operator's change of the order, and never sends more than it has", async () => {
          const order = await ordered()
          const { orderId } = order
          await dies([service(Modules.ORDER), "registerFulfillment"], "before", () =>
            desk.ship(orderId)
          )
          await operator.pressed("/admin/order-edits", { order_id: orderId })
          expect(await desk.ship(orderId)).toEqual({
            status: 400,
            message: expect.stringMatching(
              /^Order #\d+ has an edit that isn't finished, so its parcel can't go on\. Confirm it or cancel it in Admin first\.$/
            ),
          })
          await api.delete(`/admin/order-edits/${orderId}`, { headers: admin })

          await operator.edited(orderId, { quantity: 1 })
          expect(await desk.ship(orderId)).toEqual({
            status: 400,
            message: expect.stringMatching(
              /^Order #\d+ was changed after its parcel was booked, and the parcel has more pieces than the order\. Cancel its fulfilment, then press Create shipment again\.$/
            ),
          })
          expect(await cancelParcel(orderId)).toEqual(OK)
          const { reference } = await desk.shipped(orderId)
          expect(await desk.parcelsOf(orderId)).toEqual([
            expect.stringMatching(/^AK-\d+ COD 2998 CANCELED$/),
            `${reference} COD 1499 NEW`,
          ])
          expect(await heldOf(order)).toEqual({
            lines: [{ sent: 1, shipped: 0, delivered: 0 }],
            shelf: { stocked: 9, reserved: 0 },
          })
        })
      })

      describe("by Admin's Cancel", () => {
        type Cut = [at: string, of: () => object, method: string, when: "before" | "after"]
        const CUTS: Cut[] = [
          [
            ...["once the pieces were back on the shelf", () => service(Modules.INVENTORY)],
            ...["adjustInventory", "after"],
          ] as Cut,
          [
            ...["before the order said that they were", () => service(Modules.ORDER)],
            ...["cancelFulfillment", "before"],
          ] as Cut,
          ["before the courier was cancelled", () => shiprocketClient(), "cancelOrder", "before"],
          ["once the courier was cancelled", () => shiprocketClient(), "cancelOrder", "after"],
        ]
        const dead = async (order: Ordered, [, of, method, when]: Cut) => {
          await desk.shipped(order.orderId)
          await dies([of(), method], when, () => cancelParcel(order.orderId))
        }

        it.each(CUTS)(
          "which died %s, is finished by the next press: no parcel, and each piece on the shelf once",
          async (...cut: Cut) => {
            const order = await ordered()
            await dead(order, cut)

            expect(await cancelParcel(order.orderId)).toEqual(OK)
            expect(await standing(order.orderId)).toEqual([])
            expect(await heldOf(order)).toEqual(UNSENT)
            expect(await desk.parcelsOf(order.orderId)).toEqual([
              expect.stringMatching(/^AK-\d+ COD 2998 CANCELED$/),
            ])
            await operator.pressed(`/admin/orders/${order.orderId}/cancel`)
            expect((await heldOf(order)).shelf).toEqual({ stocked: 10, reserved: 0 })
          }
        )

        it.each(CUTS)(
          "which died %s, goes out all the same when Create shipment is pressed: one parcel, and each piece counted once",
          async (...cut: Cut) => {
            const order = await ordered()
            const { orderId } = order
            await dead(order, cut)

            expect(await desk.ship(orderId)).toEqual(OK)
            expect(await standing(orderId)).toHaveLength(1)
            expect(await heldOf(order)).toEqual(SENT)
            const parcels = await desk.parcelsOf(orderId)
            expect(parcels.filter((one) => one.endsWith("COD 2998 NEW"))).toHaveLength(1)
            const [row] = (await desk.shipmentsOf(orderId)).slice(-1)
            await desk.scanned(row!.awb!, "PICKED UP")
            await desk.scanned(row!.awb!, "DELIVERED")
            expect(await operator.moneyOf(orderId)).toMatchObject({
              ...{ total: 2998, outstanding: 0, recorded: ["capture 2998"] },
            })
            expect(reports()).toEqual([])
          }
        )

        it("which Shiprocket refused, stands with its pieces as before", async () => {
          const order = await ordered()
          const { orderId } = order
          const { reference } = await desk.shipped(orderId)
          const refusing = jest
            .spyOn(shiprocketClient(), "cancelOrder")
            .mockRejectedValueOnce(new ShiprocketError("refused", "Cannot cancel this order now."))
          expect((await cancelParcel(orderId)).status).not.toBe(200)
          refusing.mockRestore()
          expect(await heldOf(order)).toEqual(SENT)
          expect(await standing(orderId)).toHaveLength(1)
          expect(await actionOf(orderId)).toBeNull()
          expect(await desk.parcelsOf(orderId)).toEqual([`${reference} COD 2998 NEW`])
        })
      })

      it("by the release before, whose order reads as sent and has no parcel, gets its pieces back and one parcel", async () => {
        /** The order's lines say that all of it went, and no fulfilment of it stands. */
        const saysSent = async ({ orderId }: Ordered) => {
          const { data } = await api.get(`/admin/orders/${orderId}?fields=*items`, {
            headers: admin,
          })
          const items = [{ id: data.order.items[0].id as string, quantity: 2 }]
          await container.resolve(Modules.ORDER).registerFulfillment({ order_id: orderId, items })
        }
        // Medusa took back all but the lines, whose answer was lost.
        const lost = await ordered()
        await saysSent(lost)
        // Medusa's own cancel of a fulfilment by itself, which wrote nothing on the order.
        const cancelled = await ordered()
        const { fulfilment } = await desk.shipped(cancelled.orderId)
        await container.resolve(Modules.FULFILLMENT).cancelFulfillment(fulfilment)

        for (const order of [lost, cancelled]) {
          const { reference } = await desk.shipped(order.orderId)
          expect(await heldOf(order)).toEqual(SENT)
          expect(await standing(order.orderId)).toHaveLength(1)
          expect((await desk.parcelsOf(order.orderId)).slice(-1)).toEqual([
            `${reference} COD 2998 NEW`,
          ])
        }
      })

      it("by the release before, whose courier is cancelled and whose pieces read as sent, books no second one until its fulfilment is cancelled", async () => {
        const order = await ordered()
        const { orderId } = order
        const { reference } = await desk.shipped(orderId)
        const [row] = await desk.shipmentsOf(orderId)
        await shiprocketClient().cancelOrder(row!.sr_order_id!)
        await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .updateShipments({ id: row!.id, stage: "cancelled" })
        const { status, message } = await desk.ship(orderId)
        expect(status).toBe(400)
        expect(message).toContain(
          `has nothing left to send: its pieces are in the fulfilment of ${reference}, whose courier is cancelled. Cancel that fulfilment, then press Create shipment again.`
        )
        expect(await desk.parcelsOf(orderId)).toEqual([`${reference} COD 2998 CANCELED`])
        expect(await cancelParcel(orderId)).toEqual(OK)
        await desk.shipped(orderId)
        expect(await heldOf(order)).toEqual(SENT)
        expect(await desk.parcelsOf(orderId)).toEqual([
          `${reference} COD 2998 CANCELED`,
          `${reference}-2 COD 2998 NEW`,
        ])
      })

      describe("and whose order an edit then changed", () => {
        const shelfOf = async (order: Ordered) => (await heldOf(order)).shelf
        /** An order of so many, booked, and then edited to each of these numbers. */
        const edited = async (from: number, ...to: number[]) => {
          const order = await ordered(from)
          const { awb } = await desk.shipped(order.orderId)
          for (const quantity of to) await operator.edited(order.orderId, { quantity })
          return { order, awb }
        }
        const delivered = async ({ order, awb }: Awaited<ReturnType<typeof edited>>) => {
          await desk.scanned(awb, "PICKED UP")
          await desk.scanned(awb, "DELIVERED")
          return heldOf(order)
        }

        it("keeps reserved what is left to send, and takes no piece off the shelf twice", async () => {
          for (const [from, to, sent, reserved] of [
            [1, [2], 1, 1],
            [2, [3], 2, 1],
            [1, [2, 1], 1, 0],
          ] as const) {
            const booked = await edited(from, ...to)
            const shelf = { stocked: 10 - sent, reserved }
            expect(await shelfOf(booked.order)).toEqual(shelf)
            expect(await delivered(booked)).toEqual({
              lines: [{ sent, shipped: sent, delivered: sent }],
              shelf,
            })
          }
        })

        it("has all of its pieces back when it is cancelled, and gone once when it is booked anew", async () => {
          const { order } = await edited(1, 2)
          expect(await cancelParcel(order.orderId)).toEqual(OK)
          expect(await shelfOf(order)).toEqual({ stocked: 10, reserved: 2 })
          await desk.shipped(order.orderId)
          expect(await heldOf(order)).toEqual(SENT)
        })

        it("is counted right too when the edit was confirmed before this release, with too much reserved", async () => {
          const inventory = container.resolve(Modules.INVENTORY)
          const reservedTwice = async () => {
            const booked = await edited(1, 2)
            const { data } = await api.get(`/admin/orders/${booked.order.orderId}?fields=*items`, {
              headers: admin,
            })
            const [row] = await inventory.listReservationItems({
              line_item_id: data.order.items[0].id,
            })
            await inventory.updateReservationItems([{ id: row!.id, quantity: 2 }])
            expect(await shelfOf(booked.order)).toEqual({ stocked: 9, reserved: 2 })
            return booked
          }
          expect((await delivered(await reservedTwice())).shelf).toEqual({
            stocked: 9,
            reserved: 1,
          })
          const { order } = await reservedTwice()
          expect(await cancelParcel(order.orderId)).toEqual(OK)
          expect(await shelfOf(order)).toEqual({ stocked: 10, reserved: 2 })
        })

        it("has its pieces off the shelf once though a run had died before the edit, whatever it had written", async () => {
          for (const when of ["before", "after"] as const) {
            const order = await ordered(1)
            const { orderId } = order
            await dies([service(Modules.ORDER), "registerFulfillment"], when, () =>
              desk.ship(orderId)
            )
            await operator.edited(orderId, { quantity: 2 })
            await desk.ship(orderId)
            expect(await heldOf(order)).toEqual({
              lines: [{ sent: 1, shipped: 0, delivered: 0 }],
              shelf: { stocked: 9, reserved: 1 },
            })
          }
        })
      })

      describe("by a courier's scan", () => {
        const DELIVERED = { ...SENT, lines: [{ sent: 2, shipped: 2, delivered: 2 }] }
        const PAID = { total: 2998, outstanding: 0, recorded: ["capture 2998"] }
        const pickedUp = async () => {
          const order = await ordered()
          const { awb, fulfilment } = await desk.shipped(order.orderId)
          await desk.scanned(awb, "PICKED UP")
          return { order, awb, fulfilment }
        }

        it("which lost the answer to its last write, is delivered by the job, and its cash is recorded", async () => {
          const { order, awb } = await pickedUp()
          const logistics = service(LOGISTICS_MODULE) as Record<string, any>
          const update = logistics.updateShipments!.bind(logistics)
          const lost = jest
            .spyOn(logistics, "updateShipments")
            .mockImplementation(async (...asked) => {
              const answer = await update(...asked)
              if ((asked[0] as any).last_status_label) throw new Error("Connection terminated")
              return answer
            })
          await desk.scanned(awb, "DELIVERED")
          lost.mockRestore()
          expect((await desk.shipmentsOf(order.orderId))[0]).toMatchObject({
            last_status_label: "DELIVERED",
          })
          expect(await operator.moneyOf(order.orderId)).toMatchObject({ recorded: [] })

          later = HOUR
          await runFollowUpJob(container)
          await eventsHaveRun()
          expect(await heldOf(order)).toEqual(DELIVERED)
          expect(await operator.moneyOf(order.orderId)).toMatchObject(PAID)
        })

        it("which lost the answer when the order's own lines had it, is delivered by the job or by Mark as delivered, and its cash is recorded", async () => {
          for (const by of ["the job", "the operator"]) {
            const { order, awb, fulfilment } = await pickedUp()
            const { orderId } = order
            const restore = losesTheAnswer(service(Modules.ORDER), "registerDelivery")
            await desk.scanned(awb, "DELIVERED")
            restore()
            if (by === "the operator") {
              await operator.pressed(
                `/admin/orders/${orderId}/fulfillments/${fulfilment}/mark-as-delivered`
              )
            } else {
              later = HOUR
              await runFollowUpJob(container)
            }
            await eventsHaveRun()
            expect(await heldOf(order)).toEqual(DELIVERED)
            expect(await operator.moneyOf(orderId)).toMatchObject(PAID)
            later = 0
          }
        })

        it("which came back to the warehouse, and whose cash was taken back, isn't marked as delivered again", async () => {
          const { order, awb, fulfilment } = await pickedUp()
          const { orderId } = order
          await desk.scanned(awb, "DELIVERED")
          await desk.scanned(awb, "RTO DELIVERED")
          await runUndoCapture(container, orderId)
          const mark = `/admin/orders/${orderId}/fulfillments/${fulfilment}/mark-as-delivered`
          expect((await operator.press(mark)).status).toBe(400)
          expect(await operator.moneyOf(orderId)).toMatchObject({ outstanding: 2998, recorded: [] })
        })

        it("which couldn't be kept at first is kept once the database answers, and one that never could says what to press", async () => {
          const { order, awb } = await pickedUp()
          const away = jest
            .spyOn(service(LOGISTICS_MODULE) as Record<string, any>, "listShipments")
            .mockRejectedValueOnce(new Error("connect ECONNREFUSED"))
            .mockRejectedValueOnce(new Error("connect ECONNREFUSED"))
          await desk.scanned(awb, "DELIVERED")
          expect(await heldOf(order)).toEqual(DELIVERED)
          expect(reports()).toEqual([])

          away.mockRejectedValue(new Error("connect ECONNREFUSED"))
          const scan = { awb, label: "DELIVERED", timestamp: null }
          await expect(takeScan(container, scan, [1])).rejects.toThrow(
            "The store couldn't keep this scan, and Shiprocket tells of it once, so nothing takes it later. Look at the parcel in Shiprocket, and press Mark as shipped or Mark as delivered on its order. Error"
          )
          away.mockRestore()
        })
      })
    })
  },
})
