import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { ShiprocketError, shiprocketClient } from "../../src/modules/shiprocket/client"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture } from "../helpers/catalog"
import { buryTheDead, diesAt } from "../helpers/dying"
import { eventsHaveRun } from "../helpers/events"
import { operatorOf } from "../helpers/operator"
import { orderPlacer, recordedCaptures } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { sentWith } from "../helpers/ses"
import {
  bookedElsewhere,
  courierScan,
  givenAnotherAwb,
  standInShiprocket,
} from "../helpers/shiprocket"

jest.setTimeout(300_000)

const HOUR = 60 * 60_000

// A parcel that another courier takes over, on the booted backend (ADR 0207): Shiprocket gives it a new
// AWB on the same order, and tells the store of it by the new courier's first scan alone.

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "new-awb",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("a courier's scan of an AWB that no shipment has", () => {
      let container: MedusaContainer
      let desk: PackingDesk
      let operator: ReturnType<typeof operatorOf>
      let headers: Record<string, string>
      let sentry: ReturnType<typeof recordSentry>
      let restoreClock: () => void = () => {}
      let later = 0

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + later))
        sentry = recordSentry()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        const storefront = { "x-publishable-api-key": String(publishableKey) }
        headers = await signInOperator(container, api)
        operator = operatorOf({ api, container, admin: headers })
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const regionId = regions[0]!.id
        const place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        const fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin: headers, storefront, fixture, place })
      })
      beforeEach(() => {
        later = 0
        razorpay.reset()
      })
      afterEach(() => eventsHaveRun())
      afterAll(async () => {
        restoreClock()
        await buryTheDead()
        await sentry.close()
      })

      const pageOfAwb = (awb: string) => `https://shiprocket.co/tracking/${awb}`
      const operations = async (orderId: string) =>
        (await api.get(`/admin/orders/${orderId}/shipments`, { headers })).data
      const shippedEmails = async (orderId: string) => {
        const { data } = await api.get(`/admin/orders/${orderId}?fields=email`, { headers })
        return sentWith(data.order.email, "order-shipped")
      }

      /** A scan that Shiprocket's webhook tells of, whatever Shiprocket itself says of the parcel. */
      const told = async (body: object) => {
        const token = { "x-api-key": String(process.env.SHIPROCKET_WEBHOOK_TOKEN) }
        await api.post("/webhooks/courier-events", body, { headers: token })
        await eventsHaveRun()
      }

      describe("of a parcel that another courier took", () => {
        it("is taken, and the next ones to the door: the cash is recorded once, and the shopper's page and Admin have the new AWB and its page", async () => {
          const id = await desk.placedCod()
          const { awb: old } = await desk.shipped(id)
          await desk.scanned(old, "PICKED UP")
          const awb = await givenAnotherAwb(old)
          await desk.scanned(awb, "IN TRANSIT")

          const onItsWay = await desk.pageOf(id)
          expect(onItsWay).toMatchObject({
            stage: "shipped",
            parcel: { awb, tracking_url: pageOfAwb(awb), last_status: { label: "IN TRANSIT" } },
          })
          expect(await operations(id)).toMatchObject({
            shipment: { awb },
            fulfilment: { awb, tracking_url: pageOfAwb(awb) },
          })

          await desk.scanned(awb, "DELIVERED")
          await desk.scanned(awb, "DELIVERED")
          expect((await desk.pageOf(id)).stage).toBe("delivered")
          expect(await recordedCaptures(container, id)).toEqual([1598])
          expect(await shippedEmails(id)).toHaveLength(1)
          for (const its of [old, awb]) expect(await sentry.reported(its, "awb")).toEqual([])
        })

        it("changes nothing when it is a late one of an AWB that the parcel had before", async () => {
          const id = await desk.placedCod()
          const { awb: first } = await desk.shipped(id)
          await desk.scanned(first, "PICKED UP")
          const second = await givenAnotherAwb(first)
          await desk.scanned(second, "IN TRANSIT")
          const awb = await givenAnotherAwb(second)
          await desk.scanned(awb, "OUT FOR DELIVERY")

          const before = [await desk.pageOf(id), await operations(id)]
          for (const old of [first, second]) {
            for (const status of ["SHIPPED", "CANCELED", "DELIVERED", "RTO DELIVERED"]) {
              await desk.scanned(old, status)
            }
            expect(await sentry.reported(old, "awb")).toEqual([])
          }
          expect([await desk.pageOf(id), await operations(id)]).toEqual(before)
          expect(await recordedCaptures(container, id)).toEqual([])

          await desk.scanned(awb, "DELIVERED")
          expect(await desk.pageOf(id)).toMatchObject({ stage: "delivered", parcel: { awb } })
          expect(await recordedCaptures(container, id)).toEqual([1598])
        })

        it("sends the one email when the parcel leaves, with the new AWB and its page, and Admin has no link to the label of the old one", async () => {
          const id = await desk.placedPrepaid()
          const { awb: old } = await desk.shipped(id)
          const awb = await givenAnotherAwb(old)
          // Two of its scans at once: the new AWB is taken once.
          await Promise.all([desk.scanned(awb, "PICKED UP"), desk.scanned(awb, "IN TRANSIT")])

          expect(await desk.shipmentsOf(id)).toMatchObject([
            { awb, earlier_awbs: [old], scans_waiting: null },
          ])
          const emails = await shippedEmails(id)
          expect(emails).toHaveLength(1)
          expect(emails[0]!.text).toContain(`The tracking number is ${awb}.`)
          expect(emails[0]!.text).toContain(`Track your parcel ${pageOfAwb(awb)}`)
          expect((await operations(id)).fulfilment).toMatchObject({ awb, label_url: "" })
        })

        it("keeps the number that the operator typed in Mark as shipped beside the parcel's own", async () => {
          const id = await desk.placedCod()
          const { awb: old, fulfilment } = await desk.shipped(id)
          const { data } = await api.get(`/admin/orders/${id}?fields=*items,*fulfillments.labels`, {
            headers,
          })
          const [{ tracking_number, tracking_url, label_url }] = data.order.fulfillments[0].labels
          const typed = { tracking_number: "DTDC 5512", tracking_url: "#", label_url: "#" }
          await operator.pressed(`/admin/orders/${id}/fulfillments/${fulfilment}/shipments`, {
            items: [{ id: data.order.items[0].id, quantity: 1 }],
            labels: [typed, { tracking_number, tracking_url, label_url }],
          })
          const awb = await givenAnotherAwb(old)
          await desk.scanned(awb, "IN TRANSIT")

          expect((await desk.pageOf(id)).parcel).toMatchObject({
            awb,
            tracking_url: pageOfAwb(awb),
          })
          const after = await api.get(`/admin/orders/${id}?fields=*fulfillments.labels`, {
            headers,
          })
          const numbers = after.data.order.fulfillments[0].labels.map(
            (one: any) => one.tracking_number
          )
          expect(numbers.sort()).toEqual([awb, "DTDC 5512"].sort())
        })

        it("waits while Shiprocket can't be asked which AWB the parcel has, and is taken by the follow-up job", async () => {
          const id = await desk.placedCod()
          const { awb: old } = await desk.shipped(id)
          const awb = await givenAnotherAwb(old)
          const asked = jest
            .spyOn(shiprocketClient(), "ordersUnder")
            .mockRejectedValue(new ShiprocketError("unavailable", "the courier API is unavailable"))
          await desk.scanned(awb, "DELIVERED")
          asked.mockRestore()
          expect(await desk.pageOf(id)).toMatchObject({ stage: "packed", parcel: { awb: old } })
          expect(await sentry.reported(awb, "awb")).toMatchObject([
            { label: "courier_event_failed", courier_status: "DELIVERED" },
          ])

          later = 2 * HOUR
          const taken = { key: `scan:${awb}:DELIVERED`, outcome: "done" }
          expect(await runFollowUpJob(container)).toContainEqual(taken)
          await eventsHaveRun()
          expect(await desk.pageOf(id)).toMatchObject({ stage: "delivered", parcel: { awb } })
          expect(await recordedCaptures(container, id)).toEqual([1598])
        })

        it("leaves a pickup under the old AWB, which waits for a change of the order, to be taken once the change is over", async () => {
          const id = await desk.placedCod()
          const { awb: old } = await desk.shipped(id)
          await operator.pressed("/admin/order-edits", { order_id: id })
          await desk.scanned(old, "PICKED UP")
          const awb = await givenAnotherAwb(old)
          await desk.scanned(awb, "IN TRANSIT")
          expect(await desk.pageOf(id)).toMatchObject({ stage: "packed", parcel: { awb } })

          await api.delete(`/admin/order-edits/${id}`, { headers })
          await runFollowUpJob(container)
          await eventsHaveRun()
          expect(await desk.pageOf(id)).toMatchObject({ stage: "shipped", parcel: { awb } })
          const emails = await shippedEmails(id)
          expect(emails).toHaveLength(1)
          expect(emails[0]!.text).toContain(pageOfAwb(awb))
        })

        it("is taken by the follow-up job when the backend died as it wrote the new AWB, which is then everywhere", async () => {
          const parcels = container.resolve(Modules.FULFILLMENT)
          for (const when of ["before", "after"] as const) {
            const id = await desk.placedCod()
            const { awb: old } = await desk.shipped(id)
            const awb = await givenAnotherAwb(old)
            const scan = () => desk.scanned(awb, "PICKED UP")
            const backend = { api, database: dbConnection }
            await diesAt(backend, [parcels, "updateFulfillment"], when, scan)

            await runFollowUpJob(container)
            await eventsHaveRun()
            expect(await desk.shipmentsOf(id)).toMatchObject([
              { awb, tracking_url: pageOfAwb(awb), earlier_awbs: [old], scans_waiting: null },
            ])
            expect(await desk.pageOf(id)).toMatchObject({
              stage: "shipped",
              parcel: { awb, tracking_url: pageOfAwb(awb) },
            })
          }
        })

        it("has the next press of Create shipment go on under the new AWB, with a label of its own, when the first died before Medusa had the parcel", async () => {
          const id = await desk.placedCod()
          const parcels = container.resolve(Modules.FULFILLMENT)
          const press = () => desk.ship(id)
          await diesAt(
            { api, database: dbConnection },
            [parcels, "createFulfillment"],
            "before",
            press
          )
          const [{ awb: old }] = (await desk.shipmentsOf(id)) as [{ awb: string }]
          const awb = await givenAnotherAwb(old)
          await desk.scanned(awb, "PICKUP SCHEDULED")

          const labels = jest.spyOn(shiprocketClient(), "generateLabel")
          expect((await desk.shipped(id)).awb).toBe(awb)
          expect(labels).toHaveBeenCalledTimes(1)
          labels.mockRestore()
          expect((await operations(id)).fulfilment).toMatchObject({
            ...{ awb, tracking_url: pageOfAwb(awb), label_url: expect.stringMatching(/\.pdf$/) },
          })
        })

        it("moves nothing when Shiprocket doesn't say that the parcel has its AWB, and the operator is told once", async () => {
          const id = await desk.placedCod()
          const { awb, reference } = await desk.shipped(id)
          const picked = await courierScan(awb, "PICKED UP")
          const stranger = "788888888888"
          await told({ ...picked, awb: stranger })
          await told({ ...picked, awb: stranger, current_status: "DELIVERED" })

          expect(await desk.pageOf(id)).toMatchObject({
            stage: "packed",
            parcel: { awb, tracking_url: pageOfAwb(awb), last_status: null },
          })
          expect(await desk.shipmentsOf(id)).toMatchObject([
            { awb, earlier_awbs: null, scans_waiting: null },
          ])
          expect(await recordedCaptures(container, id)).toEqual([])
          expect(await sentry.reported(stranger, "awb")).toEqual([
            {
              label: "scan_unmatched",
              courier_status: "PICKED UP",
              value: `Shiprocket told of PICKED UP for AWB ${stranger}, as the parcel of ${reference}. It says that this parcel has AWB ${awb}, so nothing was changed`,
            },
          ])
        })

        it("moves nothing once the shipment is over, back in the warehouse or cancelled by the operator", async () => {
          const back = await desk.placedCod()
          const returned = await desk.shipped(back)
          await desk.scanned(returned.awb, "PICKED UP")
          await desk.scanned(returned.awb, "RTO DELIVERED")
          const cancelled = await desk.placedCod()
          const called = await desk.shipped(cancelled)
          const cancel = `/admin/orders/${cancelled}/fulfillments/${called.fulfilment}/cancel`
          await operator.pressed(cancel)

          for (const [id, { awb: old }] of [
            [back, returned],
            [cancelled, called],
          ] as const) {
            const awb = await givenAnotherAwb(old)
            await desk.scanned(awb, "PICKED UP")
            expect(await desk.shipmentsOf(id)).toMatchObject([
              { awb: old, earlier_awbs: null, scans_waiting: null },
            ])
            expect(await sentry.reported(awb, "awb")).toMatchObject([{ label: "scan_unmatched" }])
          }
        })
      })

      it("is told to the operator once when the store booked the parcel and has no shipment for it, and never of the old store's", async () => {
        const orderId = "order_01JZX3T9Q4M8N6P2R5S7V9W1Y3"
        const ours = await bookedElsewhere("AK-9001", orderId)
        const theirs = await bookedElsewhere("AK-9002")
        for (const awb of [ours, theirs]) {
          for (const status of ["PICKED UP", "DELIVERED"]) await desk.scanned(awb, status)
        }

        expect(await sentry.reported(ours, "awb")).toEqual([
          {
            label: "scan_unmatched",
            courier_status: "PICKED UP",
            value: `Shiprocket told of PICKED UP for AWB ${ours}, as the parcel of AK-9001. The store booked that parcel, and has no shipment under way for it`,
          },
        ])
        // An issue of its own, so the email comes though another parcel's is still open.
        expect(await sentry.issuesOf(ours, "awb")).toEqual([
          `scan_unmatched ${orderId} ${ours} PICKED UP`,
        ])
        expect(await sentry.reported(theirs, "awb")).toEqual([])
      })
    })
  },
})
