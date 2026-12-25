import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { beginOrderEditOrderWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { takeWaitingScans } from "../../src/lib/courier-scans"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import type { ParcelLabel } from "../../src/lib/parcel-marks"
import {
  ShiprocketError,
  shiprocketClient,
  type CourierOrder,
} from "../../src/modules/shiprocket/client"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, type CatalogFixture, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun, loseEvents } from "../helpers/events"
import { holdLock } from "../helpers/locks"
import { operatorOf } from "../helpers/operator"
import { orderPlacer } from "../helpers/orders"
import { packingDesk, type PackingDesk } from "../helpers/parcels"
import { standInRazorpay } from "../helpers/razorpay"
import { eventually, sentWith } from "../helpers/ses"
import { courierScan, readCourierOrder, standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(300_000)

// What Create shipment finds out before it books a courier, and what it leaves when something undoes a
// booking (ADR 0192), on the booted backend.

/** The fake Shiprocket fails the first AWB request of every shipment to this PIN code. */
const PUNE = "411001"
const HOUR = 3_600_000
const DAY = 24 * HOUR

const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "parcel-booking",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("booking a parcel", () => {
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
        const regionId = regions[0]!.id
        const place = orderPlacer({ api, headers: storefront, regionId, razorpay })
        fixture = await catalogFixture(container)
        desk = packingDesk({ api, container, admin, storefront, fixture, place })
      })

      beforeEach(() => {
        later = 0
        errors.mockClear()
      })

      afterAll(() => {
        restoreClock()
        errors.mockRestore()
      })

      /** What the store has reported to the operator since the case began. */
      const reports = () => errors.mock.calls.map(([line]) => String(line))
      const emailOf = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["customer.email"],
          filters: { id: orderId },
        })
        return String(data[0]?.customer?.email)
      }

      const deleted = async (path: string) => {
        await api.delete(path, { headers: admin })
        await eventsHaveRun()
      }

      /** Edit order: a piece taken out whole. */
      const takenOut = async (orderId: string, { variant_id }: CreatedPiece) => {
        const { data } = await api.get(`/admin/orders/${orderId}?fields=*items`, { headers: admin })
        const line = data.order.items.find(
          (item: { variant_id: string }) => item.variant_id === variant_id
        )
        const edit = `/admin/order-edits/${orderId}`
        await operator.pressed("/admin/order-edits", { order_id: orderId })
        await operator.pressed(`${edit}/items/item/${line.id}`, { quantity: 0 })
        await operator.pressed(`${edit}/request`)
        await operator.pressed(`${edit}/confirm`)
      }

      /** That the press was refused so, and that nothing was written, issued or booked for it. */
      const refused = async (orderId: string, message: RegExp) => {
        expect(await desk.ship(orderId)).toEqual({
          status: 400,
          message: expect.stringMatching(message),
        })
        expect(await desk.shipmentsOf(orderId)).toEqual([])
        expect(await desk.documentsOf(orderId)).toEqual([])
        const { data } = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
        expect(data).toMatchObject({ cod_confirmed_at: null, action: "create" })
      }

      /** Admin's Refund on the order's payment, without waiting for what it announces. */
      const refundOf = async (orderId: string, amount: number) => {
        const { data } = await api.get(
          `/admin/orders/${orderId}?fields=*payment_collections.payments`,
          { headers: admin }
        )
        const payment = data.order.payment_collections[0].payments[0].id
        const any = { headers: admin, validateStatus: () => true }
        return api.post(`/admin/payments/${payment}/refund`, { amount }, any)
      }

      describe("of an order that Medusa has a change open on", () => {
        it("waits for the operator to confirm or cancel an edit, a return or a transfer, and books nothing before", async () => {
          const edited = await desk.placedCod()
          await operator.pressed("/admin/order-edits", { order_id: edited })
          await refused(
            edited,
            /^Order #\d+ has an edit that isn't finished, so it isn't shipped\. Confirm it or cancel it in Admin first, then create the shipment\.$/
          )
          await operator.pressed(`/admin/order-edits/${edited}/request`)
          await refused(edited, /has an edit that isn't finished/)
          await deleted(`/admin/order-edits/${edited}`)
          await desk.shipped(edited)
          expect(await desk.parcelsOf(edited)).toEqual([
            expect.stringMatching(/^AK-\d+ COD 1598 NEW$/),
          ])

          // A refund's own, whose backend died before it was written on the order, is finished first.
          const refunded = await desk.placedPrepaid()
          const write = jest
            .spyOn(container.resolve(Modules.ORDER), "confirmOrderChange")
            .mockRejectedValue(new Error("Connection terminated unexpectedly"))
          const undo = jest
            .spyOn(container.resolve(Modules.ORDER), "deleteOrderChanges")
            .mockRejectedValue(new Error("Connection terminated unexpectedly"))
          await refundOf(refunded, 200)
          write.mockRestore()
          undo.mockRestore()
          await refused(
            refunded,
            /^A refund of order #\d+ had stopped halfway, so nothing was booked\. The order shows it now\. If the parcel should still go, press Create shipment again\.$/
          )
          await desk.shipped(refunded)
          expect(await desk.documentsOf(refunded)).toEqual(["invoice issued 1398 razorpay"])

          const returned = await desk.placedCod()
          const { return: begun } = await operator.pressed("/admin/returns", {
            ...{ order_id: returned, location_id: fixture.warehouse_id },
          })
          await refused(returned, /has a return that isn't finished/)
          await deleted(`/admin/returns/${begun.id}/request`)
          await desk.shipped(returned)
        })
      })

      describe("of an order paid online", () => {
        /** The order's payment, by Razorpay's own id. */
        const paymentAt = async (orderId: string) => {
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: ["payment_collections.payments.data"],
            filters: { id: orderId },
          })
          const payment = data[0]!.payment_collections![0]!.payments![0]!
          return String(payment.data!.razorpay_payment_id)
        }

        it("asks Razorpay what it still holds: what went back there alone stops it, is written on the order, and the next press goes by it", async () => {
          const whole = await desk.placedPrepaid()
          razorpay.made(await paymentAt(whole), 159_800)
          await refused(
            whole,
            /^Razorpay has given back ₹1,598 of order #\d+ that the store didn't know of, so nothing was booked\. The order shows it now\. If the parcel should still go, press Create shipment again\.$/
          )
          expect((await operator.moneyOf(whole)).recorded).toEqual(["capture 1598", "refund -1598"])
          await refused(whole, /^Order #\d+ was refunded, and a refunded order is not shipped$/)

          const part = await desk.placedPrepaid()
          razorpay.made(await paymentAt(part), 50_000)
          await refused(part, /^Razorpay has given back ₹500 of order #\d+/)
          const { reference } = await desk.shipped(part)
          expect(await desk.parcelsOf(part)).toEqual([`${reference} Prepaid 1098 NEW`])
          expect(await desk.documentsOf(part)).toEqual(["invoice issued 1098 razorpay"])
        })

        it("says the same again while what went back there couldn't be written on the order", async () => {
          const orderId = await desk.placedPrepaid()
          razorpay.made(await paymentAt(orderId), 50_000)
          const found =
            "^Razorpay has given back ₹500 of order #\\d+ that the store didn't know of, so nothing was booked\\."
          const failing = jest
            .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
            .mockRejectedValue(new Error("Connection terminated unexpectedly"))
          const unwritten = new RegExp(
            `${found} Something of this order's refunds couldn't be finished`
          )
          await refused(orderId, unwritten)
          await refused(orderId, unwritten)
          failing.mockRestore()
          await refused(orderId, new RegExp(`${found} The order shows it now\\.`))
          await desk.shipped(orderId)
          expect(await desk.documentsOf(orderId)).toEqual(["invoice issued 1098 razorpay"])
        })

        it("books nothing while Razorpay can't be asked, and says so; one read is all it asks, and none for a cash order", async () => {
          const orderId = await desk.placedPrepaid()
          const order = desk.razorpayOrderOf(orderId)
          razorpay.outage(order, "down")
          await refused(
            orderId,
            /^Razorpay can't be reached, so nobody knows whether it still holds the money of order #\d+, and nothing was booked\. Try again in a few minutes\.$/
          )
          razorpay.outage(order, "up")
          razorpay.asked.length = 0
          await desk.shipped(orderId)
          expect(razorpay.asked.map(({ call }) => call)).toEqual([
            expect.stringMatching(/^GET \/payments\/pay_\w+\/refunds$/),
          ])
          razorpay.asked.length = 0
          await desk.shipped(await desk.placedCod())
          expect(razorpay.asked).toEqual([])
        })
      })

      describe("whose address the operator corrects in Admin", () => {
        const moved = (orderId: string, change: Record<string, unknown>) =>
          operator.pressed(`/admin/orders/${orderId}`, { shipping_address: change })
        const MUMBAI = { city: "Mumbai", province: "in-mh", postal_code: "400001" }
        const BENGALURU = { city: "Bengaluru", province: "in-ka", postal_code: "560001" }
        const sentTo = async (orderId: string) =>
          Promise.all(
            (await desk.shipmentsOf(orderId)).map(async ({ sr_order_id }) => {
              const sent = await readCourierOrder(sr_order_id!)
              return [sent.billing_city, sent.billing_pincode, sent.billing_phone, sent.status]
            })
          )

        it("is booked anew for the new address when the first press had stopped, with an invoice that names it", async () => {
          const orderId = await desk.placedCod({ pin: PUNE })
          expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          await moved(orderId, { ...MUMBAI, phone: "+919812345678" })
          await desk.shipped(orderId)
          expect(await sentTo(orderId)).toEqual([
            ["Pune", PUNE, expect.any(String), "CANCELED"],
            ["Mumbai", "400001", "9812345678", "NEW"],
          ])
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice cancelled 1598 cod",
            "invoice issued 1598 cod",
          ])
          const [, invoice] = await desk.invoicesOf(orderId)
          expect(invoice!.delivery_address).toMatchObject({
            address_lines: expect.arrayContaining(["Mumbai, Maharashtra 400001"]),
            phone: "+91 98123 45678",
          })
        })

        it.each([
          ["phone number", { phone: "+919812345678" }, { phone: "+91 98123 45678" }],
          ["name", { first_name: "Ashalata" }, { name: "Ashalata Sen" }],
          [
            "street",
            { address_1: "77 New Street" },
            {
              address_lines: ["77 New Street", "Southern Avenue", `Pune, Maharashtra ${PUNE}`],
            },
          ],
        ])(
          "starts again once for a %s that was corrected: the next presses go on with the new invoice and its courier",
          async (_, change, named) => {
            const orderId = await desk.placedCod({ pin: PUNE })
            expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
            const [first] = await desk.shipmentsOf(orderId)
            await moved(orderId, change)

            expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
            const { reference } = await desk.shipped(orderId)
            await desk.shipped(orderId)
            expect(reference).toBe(`${first!.sr_order_ref}-2`)
            expect(await desk.parcelsOf(orderId)).toEqual([
              `${first!.sr_order_ref} COD 1598 CANCELED`,
              `${reference} COD 1598 NEW`,
            ])
            expect(await desk.documentsOf(orderId)).toEqual([
              "invoice cancelled 1598 cod",
              "invoice issued 1598 cod",
            ])
            const [, invoice] = await desk.invoicesOf(orderId)
            expect(invoice!.delivery_address).toMatchObject(named)
          }
        )

        it("asks once for a new e-way bill when the phone number of a parcel from ₹50,000 was corrected, and ships with it", async () => {
          const orderId = await desk.placedPrepaid({
            lines: [{ piece: await desk.piece({ price: 29_700 }), quantity: 2 }],
          })
          expect((await desk.ship(orderId)).status).toBe(200)
          const courier = shiprocketClient()
          const full = jest
            .spyOn(courier, "assignAwb")
            .mockRejectedValueOnce(new ShiprocketError("refused", "No courier has capacity"))
          const first = await desk.ship(orderId, { ewaybill_no: "181000000001" })
          full.mockRestore()
          expect(first.message).toMatch(/^Assigning the AWB failed/)
          await moved(orderId, { phone: "+919812345678" })

          expect((await desk.ship(orderId)).status).toBe(200)
          const { data } = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
          expect(data).toMatchObject({ action: "resume", ewaybill_required: true })
          expect(await desk.ship(orderId, { ewaybill_no: "181000000002" })).toMatchObject({
            status: 200,
          })
          const rows = await desk.shipmentsOf(orderId)
          expect(rows).toMatchObject([
            { stage: "cancelled", ewaybill_no: "181000000001" },
            { stage: "label_ready", ewaybill_no: "181000000002", awb: expect.any(String) },
          ])
          const invoices = await desk.invoicesOf(orderId)
          expect(invoices.map(({ status }) => status)).toEqual(["cancelled", "issued"])
          expect(await readCourierOrder(rows[1]!.sr_order_id!)).toMatchObject({
            ...{ ewaybill_no: "181000000002", invoice_number: invoices[1]!.number },
            ...{ billing_phone: "9812345678", status: "NEW" },
          })
        })

        it("has an invoice that names the new address when its parcel was cancelled for it", async () => {
          const orderId = await desk.placedCod({ pin: "400001" })
          const { fulfilment } = await desk.shipped(orderId)
          await operator.pressed(`/admin/orders/${orderId}/fulfillments/${fulfilment}/cancel`)
          await moved(orderId, { address_1: "4 Marine Drive" })
          await desk.shipped(orderId)
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice cancelled 1598 cod",
            "invoice issued 1598 cod",
          ])
        })

        /** Where the last courier that was booked for the order goes. */
        const streetOf = async (orderId: string) => {
          const [row] = (await desk.shipmentsOf(orderId)).slice(-1)
          return (await readCourierOrder(row!.sr_order_id!)).billing_address
        }

        it("is booked anew for the new street where the invoice stands, since a credit note answers it", async () => {
          const orderId = await desk.placedPrepaid({ pin: PUNE })
          await desk.ship(orderId)
          const { fulfilment } = await desk.shipped(orderId)
          expect((await operator.refund(orderId, 200)).status).toBe(200)
          await operator.pressed(`/admin/orders/${orderId}/fulfillments/${fulfilment}/cancel`)
          // The next one is credited at once too: no new invoice will say it.
          expect((await operator.refund(orderId, 100)).status).toBe(200)
          const documents = [
            "invoice issued 1598 razorpay",
            "credit_note issued 200 refund",
            "credit_note issued 100 refund",
          ]
          expect(await desk.documentsOf(orderId)).toEqual(documents)
          expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)

          await moved(orderId, { address_1: "77 New Street" })
          expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          await desk.shipped(orderId)
          expect(await streetOf(orderId)).toBe("77 New Street")
          expect((await sentTo(orderId)).map(([, , , status]) => status)).toEqual([
            ...["CANCELED", "CANCELED", "NEW"],
          ])
          expect(await desk.documentsOf(orderId)).toEqual(documents)
        })

        it("goes to the new street though the answer to the booking for the old one was lost", async () => {
          const orderId = await desk.placedPrepaid()
          const { fulfilment } = await desk.shipped(orderId)
          expect((await operator.refund(orderId, 200)).status).toBe(200)
          await operator.pressed(`/admin/orders/${orderId}/fulfillments/${fulfilment}/cancel`)
          const courier = shiprocketClient()
          const create = courier.createOrder.bind(courier)
          const lost = jest.spyOn(courier, "createOrder").mockImplementationOnce(async (order) => {
            await create(order)
            throw new ShiprocketError("unavailable", "the courier API is unavailable (order)")
          })
          expect((await desk.ship(orderId)).message).toMatch(
            /^Creating the Shiprocket order failed/
          )
          lost.mockRestore()
          const [, unheard] = await desk.shipmentsOf(orderId)
          await moved(orderId, { address_1: "77 New Street" })
          await desk.shipped(orderId)
          expect(await streetOf(orderId)).toBe("77 New Street")
          expect(await courier.findOrder(unheard!.sr_order_ref)).toBeNull()
        })

        it("is told to the operator when it was corrected while the courier was being booked for the old one", async () => {
          const orderId = await desk.placedCod()
          const courier = shiprocketClient()
          const label = courier.generateLabel.bind(courier)
          // The correction's own event finds no parcel yet: only the press can tell, once it is booked.
          const found = loseEvents(container, "order.updated")
          const meanwhile = jest
            .spyOn(courier, "generateLabel")
            .mockImplementationOnce(async (id) => {
              const address = { shipping_address: { address_1: "77 New Street" } }
              await api.post(`/admin/orders/${orderId}`, address, { headers: admin })
              return label(id)
            })
          const { awb, reference } = await desk.shipped(orderId)
          meanwhile.mockRestore()
          found()
          expect(reports()).toEqual([
            `parcel_outgrown order_id=${orderId} awb=${awb} cause=Order #${reference.slice(3)} was changed after its parcel was booked. The courier has 1 piece as ${reference}, and collects ₹1,598. The parcel goes to the address from before the change`,
          ])
        })

        it("isn't booked across a state line that its GST wasn't charged for, until the address is back", async () => {
          const orderId = await desk.placedCod()
          await moved(orderId, BENGALURU)
          await refused(
            orderId,
            /^Order #\d+ was charged CGST and SGST, as a delivery inside West Bengal is, and its address is in Karnataka now\. No invoice could state both, so it isn't shipped\. “An order that Create shipment refuses” in deploy\/README\.md says what to do\.$/
          )
          await moved(orderId, { city: "Kolkata", province: "in-wb", postal_code: "700029" })
          await desk.shipped(orderId)

          const away = await desk.placedCod({ pin: "400001" })
          await moved(away, { city: "Kolkata", province: "in-wb", postal_code: "700029" })
          await refused(
            away,
            /was charged IGST, as a delivery outside West Bengal is, and its address is in West Bengal now\./
          )
        })
      })

      it("ships what is left when the piece with the highest GST was taken out, its delivery at the rate of what the parcel carries", async () => {
        const cheap = await desk.piece({ price: 649, gst: "flat_5" })
        const dear = await desk.piece({ price: 399, gst: "flat_18" })
        const orderId = await desk.placedCod({ lines: [{ piece: cheap }, { piece: dear }] })
        await takenOut(orderId, dear)

        const { reference } = await desk.shipped(orderId)
        expect(await desk.parcelsOf(orderId)).toEqual([`${reference} COD 748 NEW`])
        const [invoice] = await desk.invoicesOf(orderId)
        expect(invoice!.lines).toMatchObject([
          { quantity: 1, line_total_paise: 64_900, rate_bp: 500 },
        ])
        // ₹99 with 5% in it: ₹94.29 and ₹4.71 of GST.
        expect(invoice!.shipping).toMatchObject({
          ...{ line_total_paise: 9_900, taxable_paise: 9_429, rate_bp: 500 },
          ...{ cgst_paise: 235, sgst_paise: 236 },
        })
      })

      describe("under a number that Shiprocket has had", () => {
        /** The next order placed takes this number, as one that a restored database gives out again. */
        const numbered = (number: number) =>
          dbConnection.raw(`alter sequence order_display_id_seq restart with ${number}`)
        /** An order of the day that a restore lost: Shiprocket has it, and the store has it no more. */
        const lost = async (orderId: string, number: number) => {
          const gone = number + 50_000
          await dbConnection.raw(`update "order" set display_id = ${gone} where id = '${orderId}'`)
          await dbConnection.raw(`update shipment set sr_order_ref = 'AK-${gone}', awb = null
            where order_id = '${orderId}'`)
        }
        const another = (number: number, facts: string) => ({
          status: 400,
          message: `Creating the Shiprocket order failed: Shiprocket already has another order AK-${number} (${facts}), so this one wasn't booked. Look at that order in Shiprocket, then press Create shipment to book this one as AK-${number}-2.`,
        })
        /** Create Custom Order, with this done at Shiprocket right before the store's order comes in. */
        const before = (meanwhile: (order: CourierOrder) => Promise<unknown>) => {
          const courier = shiprocketClient()
          const create = courier.createOrder.bind(courier)
          return jest.spyOn(courier, "createOrder").mockImplementationOnce(async (order) => {
            await meanwhile(order)
            return create(order)
          })
        }
        const others = { payment_method: "Prepaid", billing_phone: "9811111111" } as const

        it("is never another shopper's parcel, whatever is the same of the two: the next number is booked", async () => {
          // The same way to pay, amount and PIN code.
          await numbered(7101)
          const first = await desk.placedCod()
          const { awb } = await desk.shipped(first)
          await lost(first, 7101)
          await numbered(7101)
          const second = await desk.placedCod()
          expect(await desk.ship(second)).toEqual(another(7101, "COD, ₹1,598, to PIN code 700029"))
          const parcel = await desk.shipped(second)
          expect(parcel.reference).toBe("AK-7101-2")
          expect(parcel.awb).not.toBe(awb)

          // Another amount, paid online, and the first one's courier hasn't been assigned yet.
          await numbered(7102)
          const waiting = await desk.placedCod({ pin: PUNE })
          expect((await desk.ship(waiting)).message).toMatch(/^Assigning the AWB failed/)
          await lost(waiting, 7102)
          await numbered(7102)
          const paid = await desk.placedPrepaid({
            lines: [{ piece: await desk.piece({ price: 2599 }) }],
          })
          expect(await desk.ship(paid)).toEqual(another(7102, "COD, ₹1,598, to PIN code 411001"))
          await desk.shipped(paid)
          expect(await desk.parcelsOf(paid)).toEqual(["AK-7102-2 Prepaid 2599 NEW"])
        })

        it("is no order that was cancelled there, which Shiprocket would answer with", async () => {
          await numbered(7103)
          const first = await desk.placedCod()
          await desk.shipped(first)
          const [row] = await desk.shipmentsOf(first)
          await shiprocketClient().cancelOrder(row!.sr_order_id!)
          await lost(first, 7103)
          await numbered(7103)
          const second = await desk.placedCod()
          expect(await desk.ship(second)).toEqual(
            another(7103, "cancelled, COD, ₹1,598, to PIN code 700029")
          )
          expect((await desk.shipped(second)).reference).toBe("AK-7103-2")
        })

        it("is no order that came in between the look and the booking, once Shiprocket's answer shows that it isn't new", async () => {
          const courier = shiprocketClient()
          await numbered(7104)
          const orderId = await desk.placedCod()
          const taken = before(async (order) => {
            const made = await courier.createOrder({ ...order, ...others, comment: undefined })
            await courier.assignAwb(made.shipmentId)
          })
          expect(await desk.ship(orderId)).toEqual(
            another(7104, "Prepaid, ₹1,598, to PIN code 700029")
          )
          taken.mockRestore()
          await desk.shipped(orderId)
          expect(await desk.parcelsOf(orderId)).toEqual(["AK-7104-2 COD 1598 NEW"])
        })

        it("is this order's own when the store lost the word of it, by the order's own id, though the phone is masked", async () => {
          const courier = shiprocketClient()
          await numbered(7105)
          const orderId = await desk.placedCod()
          const create = courier.createOrder.bind(courier)
          let awb = ""
          const lostAnswer = jest
            .spyOn(courier, "createOrder")
            .mockImplementationOnce(async (order) => {
              const made = await create({ ...order, billing_phone: "xxxxxxxxxx" })
              awb = (await courier.assignAwb(made.shipmentId)).awb
              throw new ShiprocketError("unavailable", "the courier API is unavailable (order)")
            })
          expect((await desk.ship(orderId)).message).toMatch(
            /^Creating the Shiprocket order failed: the courier API is unavailable/
          )
          const parcel = await desk.shipped(orderId)
          lostAnswer.mockRestore()
          expect(parcel).toMatchObject({ reference: "AK-7105", awb })
          expect(await desk.parcelsOf(orderId)).toHaveLength(1)
        })

        it("isn't booked blind: while Shiprocket can't say what it has, nothing is created", async () => {
          const courier = shiprocketClient()
          await numbered(7106)
          const orderId = await desk.placedCod()
          const away = new ShiprocketError(
            "unavailable",
            "the courier API is unavailable (find_order)"
          )
          const look = jest.spyOn(courier, "ordersUnder").mockRejectedValueOnce(away)
          const create = jest.spyOn(courier, "createOrder")
          expect(await desk.ship(orderId)).toEqual({
            status: 400,
            message:
              "Creating the Shiprocket order failed: the courier API is unavailable (find_order). Press Resume shipment to try again.",
          })
          expect(create).not.toHaveBeenCalled()
          look.mockRestore()
          create.mockRestore()
          expect((await desk.shipped(orderId)).reference).toBe("AK-7106")
        })
      })

      describe("whose parcel is on its way", () => {
        const PENDING = [{ fulfilled: 1, delivered: 0 }]
        /** What the order's own lines say went, and arrived. */
        const linesOf = async (orderId: string) => {
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: ["items.detail.fulfilled_quantity", "items.detail.delivered_quantity"],
            filters: { id: orderId },
          })
          return data[0]!.items!.map((item: any) => ({
            fulfilled: Number(item.detail.fulfilled_quantity),
            delivered: Number(item.detail.delivered_quantity),
          }))
        }
        /**
         * Has the first run that comes to one of these calls of Medusa's wait for the second, and then
         * both go on, if nothing keeps them apart: for 3 seconds at most. The function undoes it.
         */
        const meeting = (service: object, ...methods: string[]) => {
          const calls = service as Record<string, (...asked: unknown[]) => Promise<unknown>>
          let come = 0
          let both: () => void = () => {}
          const met = new Promise<void>((resolve) => (both = resolve))
          const spies = methods.map((method) => {
            const call = calls[method]!.bind(service)
            return jest.spyOn(calls, method).mockImplementation(async (...asked) => {
              come += 1
              if (come === 2) both()
              await Promise.race([met, new Promise((resolve) => setTimeout(resolve, 3_000))])
              return call(...asked)
            })
          })
          return () => spies.forEach((spy) => spy.mockRestore())
        }

        /** The same where Medusa writes an order's lines, which it does anew for each change of them. */
        const atTheLines = () => {
          const { orderItemService_ } = container.resolve(Modules.ORDER) as unknown as {
            orderItemService_: object
          }
          return meeting(orderItemService_, "upsert")
        }

        it("takes the courier's scans that came while a change was open once it is closed, and tells of each once", async () => {
          const orderId = await desk.placedCod()
          const { awb, reference } = await desk.shipped(orderId)
          await operator.pressed("/admin/order-edits", { order_id: orderId })
          await desk.scanned(awb, "PICKED UP")
          await desk.scanned(awb, "DELIVERED")
          const told = (status: string) =>
            `courier_event_failed awb=${awb} courier_status=${status} cause=The order of ${reference} has an edit that isn't finished, so ${status} can't be written on it. Confirm it or cancel it in Admin, and the store writes it by itself within a few minutes`
          expect(reports()).toEqual([told("PICKED UP"), told("DELIVERED")])
          await runFollowUpJob(container)
          expect(await linesOf(orderId)).toEqual(PENDING)
          expect((await operator.moneyOf(orderId)).recorded).toEqual([])

          await deleted(`/admin/order-edits/${orderId}`)
          const took = await runFollowUpJob(container)
          await eventsHaveRun()
          expect(took).toEqual([
            { key: `scan:${awb}:PICKED UP`, outcome: "done" },
            { key: `scan:${awb}:DELIVERED`, outcome: "done" },
          ])
          expect(await linesOf(orderId)).toEqual([{ fulfilled: 1, delivered: 1 }])
          expect((await operator.moneyOf(orderId)).recorded).toEqual(["capture 1598"])
          expect((await desk.pageOf(orderId)).stage).toBe("delivered")
          expect(reports()).toHaveLength(2)
          expect(await runFollowUpJob(container)).toEqual([])
        })

        it("keeps when a scan came, for one that Shiprocket gives no time of", async () => {
          const orderId = await desk.placedCod()
          const { awb } = await desk.shipped(orderId)
          await operator.pressed("/admin/order-edits", { order_id: orderId })
          const { current_timestamp: _, ...scan } = await courierScan(awb, "PICKED UP")
          const headers = { "x-api-key": String(process.env.SHIPROCKET_WEBHOOK_TOKEN) }
          const came = Date.now()
          await api.post("/webhooks/courier-events", scan, { headers })
          await deleted(`/admin/order-edits/${orderId}`)
          later = 2 * HOUR
          await runFollowUpJob(container)
          const [row] = await desk.shipmentsOf(orderId)
          expect(row).toMatchObject({ last_status_label: "PICKED UP", scans_waiting: null })
          expect(new Date(row!.last_status_at!).getTime() - came).toBeLessThan(HOUR)
        })

        it("takes a scan that failed for another reason in an hour, and tells of it no more until it gives it up", async () => {
          const orderId = await desk.placedCod()
          const { awb } = await desk.shipped(orderId)
          const tracking = jest
            .spyOn(shiprocketClient(), "trackingStatus")
            .mockRejectedValue(new ShiprocketError("unavailable", "the courier API is unavailable"))
          await desk.scanned(awb, "DELIVERED")
          expect(reports()).toHaveLength(1)
          expect(await runFollowUpJob(container)).toEqual([])
          for (let hour = 1; hour <= 71; hour += 1) {
            later = hour * HOUR
            await takeWaitingScans(container, new Date(Date.now() + later), HOUR)
          }
          expect(reports()).toEqual([
            expect.stringMatching(/ courier_status=DELIVERED cause=ShiprocketError$/),
            expect.stringMatching(
              / cause=The store has tried to take this scan for 3 days, and gives it up\. ShiprocketError$/
            ),
          ])
          tracking.mockRestore()
          later += 2 * HOUR
          expect(await takeWaitingScans(container, new Date(Date.now() + later), HOUR)).toEqual([])
        })

        it("keeps a scan that comes while another run has the parcel in hand, as one that died a moment ago", async () => {
          const orderId = await desk.placedCod()
          const { awb } = await desk.shipped(orderId)
          const release = await holdLock(container, `courier:${awb}`)
          const scan = desk.scanned(awb, "PICKED UP")
          await eventually(async () =>
            JSON.stringify((await desk.shipmentsOf(orderId))[0]!.scans_waiting).includes(
              "PICKED UP"
            )
          ).finally(release)
          await scan
          expect((await desk.pageOf(orderId)).stage).toBe("shipped")
        })

        it("is cancelled and marked as shipped on its order's page alone: Medusa's routes of a fulfilment by itself change nothing", async () => {
          const orderId = await desk.placedPrepaid()
          const { fulfilment } = await desk.shipped(orderId)

          for (const [route, body] of [
            ["shipment", { labels: [] }],
            ["cancel", {}],
          ] as const) {
            const path = `/admin/fulfillments/${fulfilment}/${route}`
            expect(await operator.press(path, body)).toMatchObject({
              status: 400,
              data: {
                message:
                  "Nothing was changed. A parcel is cancelled, shipped or delivered on its order's page, " +
                  "which keeps the order, the courier and the store's own record together. Press the button there.",
              },
            })
          }

          expect(await desk.parcelsOf(orderId)).toEqual([
            expect.stringMatching(/Prepaid 1598 NEW$/),
          ])
          const { data } = await api.get(`/admin/orders/${orderId}?fields=*fulfillments`, {
            headers: admin,
          })
          expect(data.order.fulfillments).toMatchObject([{ shipped_at: null, canceled_at: null }])
          const cancel = `/admin/orders/${orderId}/fulfillments/${fulfilment}/cancel`
          expect((await operator.press(cancel)).status).toBe(200)
        })

        it("has a refund, and a fulfilment cancelled in Admin, wait for the courier's scan, and the scan for them", async () => {
          const refunded = await desk.placedPrepaid()
          const parcel = await desk.shipped(refunded)
          await desk.scanned(parcel.awb, "PICKED UP")
          const undo = atTheLines()
          const [refund] = await Promise.all([
            refundOf(refunded, 200),
            desk.scanned(parcel.awb, "DELIVERED"),
          ])
          undo()
          await eventsHaveRun()
          expect(refund.status).toBe(200)
          expect(await linesOf(refunded)).toEqual([{ fulfilled: 1, delivered: 1 }])
          expect(await operator.moneyOf(refunded)).toMatchObject({ total: 1398, outstanding: 0 })

          const orderId = await desk.placedCod()
          const { awb, fulfilment } = await desk.shipped(orderId)
          const undoTheOther = atTheLines()
          await Promise.all([
            operator.press(`/admin/orders/${orderId}/fulfillments/${fulfilment}/cancel`),
            desk.scanned(awb, "PICKED UP"),
          ])
          undoTheOther()
          await eventsHaveRun()
          // Whichever came first, the lines and the fulfilment say the same of the parcel.
          const { data } = await api.get(
            `/admin/orders/${orderId}?fields=*items.detail,*fulfillments`,
            { headers: admin }
          )
          const [{ shipped_at, canceled_at }] = data.order.fulfillments
          expect(Boolean(shipped_at)).toBe(!canceled_at)
          expect(data.order.items.map(({ detail }: any) => detail.shipped_quantity)).toEqual([
            shipped_at ? 1 : 0,
          ])
        })

        it("is told to the operator when the order is edited or its address corrected, with what the courier has, once each", async () => {
          const orderId = await desk.placedCod()
          const { awb, reference } = await desk.shipped(orderId)
          expect(reports()).toEqual([])
          const order = reference.slice(3)
          const booked = `parcel_outgrown order_id=${orderId} awb=${awb} cause=Order #${order} was changed after its parcel was booked. The courier has 1 piece as ${reference}, and collects ₹1,598.`
          const elsewhere = "The parcel goes to the address from before the change"
          const line = "2 pieces more on the order aren't in it, and no other parcel takes them"

          const address = { shipping_address: { address_1: "14 Lake Road" } }
          await operator.pressed(`/admin/orders/${orderId}`, address)
          await operator.pressed(`/admin/orders/${orderId}`, { metadata: { note: "called" } })
          expect(reports()).toEqual([`${booked} ${elsewhere}`])
          await operator.edited(orderId, { quantity: 3 })
          expect(reports()).toEqual([`${booked} ${elsewhere}`, `${booked} ${elsewhere}. ${line}`])
          expect(await desk.ship(orderId)).toEqual({
            status: 400,
            message: `Order #${order} has its parcel already, ${reference}, and 2 pieces more that aren't in it. The store books one parcel for an order, so nothing was booked. “A parcel that no longer matches its order” in deploy/README.md says what to do.`,
          })
          expect(await desk.parcelsOf(orderId)).toHaveLength(1)
        })

        it("lets go of the pieces that a dead backend left reserved though they were sent, by the next press or the courier's scan", async () => {
          const inventory = container.resolve(Modules.INVENTORY)
          const sentAndReserved = async () => {
            const piece = await desk.piece()
            const orderId = await desk.placedCod({ lines: [{ piece }] })
            const { awb } = await desk.shipped(orderId)
            const { data } = await api.get(`/admin/orders/${orderId}?fields=*items`, {
              headers: admin,
            })
            // The two are one write (lib/parcel-pieces.ts), so neither was done.
            await inventory.adjustInventory(piece.inventory_item_id, fixture.warehouse_id, 1)
            await inventory.restoreReservationItemsByLineItem(data.order.items[0].id)
            const [row] = await desk.shipmentsOf(orderId)
            await dbConnection.raw(
              `update shipment set fulfillment_id = null where id = '${row!.id}'`
            )
            const shelf = async () => {
              const [level] = await inventory.listInventoryLevels({
                inventory_item_id: piece.inventory_item_id,
              })
              return [Number(level!.stocked_quantity), Number(level!.reserved_quantity)]
            }
            expect(await shelf()).toEqual([10, 1])
            return { orderId, awb, shelf }
          }
          const pressed = await sentAndReserved()
          expect((await desk.ship(pressed.orderId)).status).toBe(200)
          expect(await pressed.shelf()).toEqual([9, 0])
          const scanned = await sentAndReserved()
          await desk.scanned(scanned.awb, "PICKED UP")
          expect(await scanned.shelf()).toEqual([9, 0])
        })

        it("is delivered once when the operator marks it so as the courier's Delivered comes in", async () => {
          const orderId = await desk.placedCod()
          const { awb, fulfilment } = await desk.shipped(orderId)
          await desk.scanned(awb, "PICKED UP")
          const mark = `/admin/orders/${orderId}/fulfillments/${fulfilment}/mark-as-delivered`
          // Medusa marks the fulfilment and writes the order's lines side by side. At each of the two the
          // first run to come waits for the other, for 3 seconds at most, if nothing keeps them apart.
          const undo = [
            meeting(container.resolve(Modules.FULFILLMENT), "updateFulfillment"),
            meeting(container.resolve(Modules.ORDER), "registerDelivery"),
          ]
          await Promise.all([operator.press(mark), desk.scanned(awb, "DELIVERED")])
          for (const one of undo) one()
          await eventsHaveRun()
          expect(await linesOf(orderId)).toEqual([{ fulfilled: 1, delivered: 1 }])
          expect(await operator.moneyOf(orderId)).toMatchObject({
            ...{ total: 1598, outstanding: 0, recorded: ["capture 1598"] },
          })
        })

        it("keeps its tracking page when the operator marks it as shipped with a number and no link, as Admin sends it", async () => {
          const shippedByHand = async (label: object | null, withOwn = false) => {
            const orderId = await desk.placedCod()
            const { awb, fulfilment } = await desk.shipped(orderId)
            const { data } = await api.get(
              `/admin/orders/${orderId}?fields=*items,*fulfillments.labels`,
              { headers: admin }
            )
            const own = data.order.fulfillments[0].labels.map((one: ParcelLabel) => ({
              tracking_number: one.tracking_number,
              ...{ tracking_url: one.tracking_url, label_url: one.label_url },
            }))
            const labels = label
              ? [{ tracking_number: awb, ...label }, ...(withOwn ? own : [])]
              : undefined
            await operator.pressed(
              `/admin/orders/${orderId}/fulfillments/${fulfilment}/shipments`,
              {
                items: [{ id: data.order.items[0].id, quantity: 1 }],
                ...(labels && { labels }),
              }
            )
            return { orderId, awb, parcel: (await desk.pageOf(orderId)).parcel }
          }
          const none = { tracking_url: "#", label_url: "#" }
          for (const label of [none, null]) {
            const { orderId, awb, parcel } = await shippedByHand(label)
            const tracking_url = `https://shiprocket.co/tracking/${awb}`
            expect(parcel).toEqual({ awb, tracking_url, last_status: null })
            const [email] = await sentWith(await emailOf(orderId), "order-shipped")
            expect(email!.text).toContain(tracking_url)
          }
          // Another courier's number, which Admin's form sends before the parcel's own label.
          const typed = await shippedByHand({ ...none, tracking_number: "DTDC 5512" }, true)
          const tracking_url = `https://shiprocket.co/tracking/${typed.awb}`
          expect(typed.parcel).toMatchObject({ awb: typed.awb, tracking_url })
          expect(await sentWith(await emailOf(typed.orderId), "order-shipped")).toHaveLength(1)
          // And alone, as another client can send it: the page opens, with no link to follow.
          const other = await shippedByHand({ ...none, tracking_number: "DTDC 5512" })
          expect(other.parcel).toBeNull()
          expect(reports()).toEqual([])
        })
      })

      describe("whose tax documents it leaves right", () => {
        it("replaces the invoice of an order edited down before anything left, with no credit note for the refund of the difference", async () => {
          const cheap = await desk.piece({ price: 649, gst: "flat_5" })
          const dear = await desk.piece({ price: 399, gst: "flat_18" })
          const orderId = await desk.placedPrepaid({ lines: [{ piece: cheap }, { piece: dear }] })
          const { fulfilment } = await desk.shipped(orderId)
          await operator.pressed(`/admin/orders/${orderId}/fulfillments/${fulfilment}/cancel`)
          await takenOut(orderId, dear)
          expect((await desk.ship(orderId)).message).toMatch(/Refund the shopper ₹399 in Admin/)
          expect((await operator.refund(orderId, 399)).status).toBe(200)
          expect(await desk.documentsOf(orderId)).toEqual(["invoice issued 1147 razorpay"])

          await desk.shipped(orderId)
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice cancelled 1147 razorpay",
            "invoice issued 748 razorpay",
          ])
          const [, invoice] = await desk.invoicesOf(orderId)
          expect(invoice!.lines).toMatchObject([{ line_total_paise: 64_900, rate_bp: 500 }])
          const [row] = (await desk.shipmentsOf(orderId)).slice(-1)
          expect((await readCourierOrder(row!.sr_order_id!)).order_items).toHaveLength(1)
          // The job looks for missing credit notes from 3 hours on.
          later = 4 * HOUR
          await runFollowUpJob(container)
          await eventsHaveRun()
          expect(await desk.documentsOf(orderId)).toHaveLength(2)
        })

        /** A cash order edited up after its parcel was booked, delivered, and then marked as paid. */
        const editedUpAfterBooking = async () => {
          const orderId = await desk.placedCod()
          const { awb } = await desk.shipped(orderId)
          await operator.edited(orderId, { quantity: 2 })
          await desk.scanned(awb, "PICKED UP")
          await desk.scanned(awb, "DELIVERED")
          expect((await (await operator.markAsPaid(orderId))()).status).toBe(200)
          expect((await operator.moneyOf(orderId)).recorded).toEqual(["capture 3097"])
          return orderId
        }
        const byUpi = { provider: "pp_system_default", note: "UTR428811223344" }

        it("credits the piece of an order edited up after its parcel that came back, though more was paid than invoiced", async () => {
          const orderId = await editedUpAfterBooking()
          await operator.returned(orderId, { goes: [1], locationId: fixture.warehouse_id })
          expect((await operator.refund(orderId, 1499, byUpi)).status).toBe(200)
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 1598 cod",
            "credit_note issued 1499 return",
          ])
        })

        it("credits nothing when the order goes back to what its parcel has, and the shopper gets the rest back", async () => {
          const orderId = await editedUpAfterBooking()
          await operator.edited(orderId, { quantity: 1 })
          expect((await operator.refund(orderId, 1499, byUpi)).status).toBe(200)
          expect(await desk.documentsOf(orderId)).toEqual(["invoice issued 1598 cod"])
        })

        it("credits everything at once when all of it went back after a first press that stopped, and nothing is left to ship", async () => {
          const orderId = await desk.placedPrepaid({ pin: PUNE })
          expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          expect((await operator.refund(orderId, 1598)).status).toBe(200)
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 1598 razorpay",
            "credit_note issued 1598 refund",
          ])
        })

        it("ships in the next month what is left of an order whose invoice can't be replaced any more, the note of its refund first", async () => {
          const orderId = await desk.placedPrepaid({ pin: PUNE })
          expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          expect((await operator.refund(orderId, 300)).status).toBe(200)
          expect(await desk.documentsOf(orderId)).toHaveLength(1)
          later = 40 * DAY
          const { reference } = await desk.shipped(orderId)
          expect(reference).toMatch(/^AK-\d+$/)
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 1598 razorpay",
            "credit_note issued 300 refund",
          ])
        })

        it("credits a refund for goodwill once, whatever is paid and given back after it", async () => {
          const orderId = await desk.placedPrepaid()
          const { awb } = await desk.shipped(orderId)
          await desk.scanned(awb, "PICKED UP")
          await desk.scanned(awb, "DELIVERED")
          expect((await operator.refund(orderId, 200)).status).toBe(200)
          await operator.edited(orderId, { quantity: 2 })
          expect((await (await operator.markAsPaid(orderId))()).status).toBe(200)
          await operator.edited(orderId, { quantity: 1 })
          // More than Medusa's own sums say is owed, so the store asks once whether it is meant.
          const { data } = await api.get(
            `/admin/orders/${orderId}?fields=*payment_collections.payments`,
            { headers: admin }
          )
          const upi = data.order.payment_collections
            .flatMap(({ payments }: any) => payments)
            .find((one: any) => one.provider_id === byUpi.provider)
          const reasons = await api.get("/admin/refund-reasons", { headers: admin })
          const refund = {
            ...{ amount: 1499, note: byUpi.note },
            refund_reason_id: reasons.data.refund_reasons[0].id,
          }
          await operator.press(`/admin/payments/${upi.id}/refund`, refund)
          await operator.press(`/admin/payments/${upi.id}/refund`, refund)
          expect((await operator.moneyOf(orderId)).recorded).toEqual([
            ...["capture 1598", "refund -200", "capture 1499", "refund -1499"],
          ])
          expect(await desk.documentsOf(orderId)).toEqual([
            "invoice issued 1598 razorpay",
            "credit_note issued 200 refund",
          ])
        })

        it("takes no e-way bill made from an invoice that this press replaces", async () => {
          const orderId = await desk.placedPrepaid({
            lines: [{ piece: await desk.piece({ price: 29_700 }), quantity: 2 }],
          })
          expect((await desk.ship(orderId)).status).toBe(200)
          await operator.edited(orderId, { quantity: 3 })
          expect((await (await operator.markAsPaid(orderId))()).status).toBe(200)

          expect((await desk.ship(orderId, { ewaybill_no: "181000000001" })).status).toBe(200)
          const rows = await desk.shipmentsOf(orderId)
          expect(rows.at(-1)).toMatchObject({
            stage: "draft",
            ewaybill_no: null,
            sr_order_id: null,
          })
          expect(await desk.documentsOf(orderId)).toMatchObject([
            expect.stringMatching(/^invoice cancelled/),
            expect.stringMatching(/^invoice issued/),
          ])
          expect((await desk.ship(orderId, { ewaybill_no: "181000000002" })).status).toBe(200)
          const [booked] = (await desk.shipmentsOf(orderId)).slice(-1)
          expect(await readCourierOrder(booked!.sr_order_id!)).toMatchObject({
            ewaybill_no: "181000000002",
          })
        })

        it("asks for no second e-way bill when the parcel is booked anew on the same invoice", async () => {
          const orderId = await desk.placedPrepaid({
            lines: [{ piece: await desk.piece({ price: 29_700 }), quantity: 2 }],
            pin: PUNE,
          })
          expect((await desk.ship(orderId)).status).toBe(200)
          const number = { ewaybill_no: "181000000001" }
          expect((await desk.ship(orderId, number)).message).toMatch(/^Assigning the AWB failed/)
          // Somebody cancels it in Shiprocket's panel.
          const [row] = await desk.shipmentsOf(orderId)
          await shiprocketClient().cancelOrder(row!.sr_order_id!)

          expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
          const { reference } = await desk.shipped(orderId)
          expect(reference).toBe(`${row!.sr_order_ref}-2`)
          const [booked] = (await desk.shipmentsOf(orderId)).slice(-1)
          expect(await readCourierOrder(booked!.sr_order_id!)).toMatchObject(number)
          expect(await desk.documentsOf(orderId)).toHaveLength(1)
        })
      })

      it("leaves no order at Shiprocket whose answer was lost, once the order is edited or cancelled, and touches no other's", async () => {
        const courier = shiprocketClient()
        /** The first press books at Shiprocket, `as` this order or another's, and never hears so. */
        const unheard = async (as: object = {}) => {
          const orderId = await desk.placedCod()
          const create = courier.createOrder.bind(courier)
          let reference = ""
          const lost = jest.spyOn(courier, "createOrder").mockImplementationOnce(async (order) => {
            reference = order.order_id
            await create({ ...order, ...as })
            throw new ShiprocketError("unavailable", "the courier API is unavailable (order)")
          })
          expect((await desk.ship(orderId)).message).toMatch(
            /^Creating the Shiprocket order failed/
          )
          lost.mockRestore()
          return { orderId, reference }
        }
        await dbConnection.raw(`alter sequence order_display_id_seq restart with 7201`)
        const edited = await unheard()
        await operator.edited(edited.orderId, { quantity: 2 })
        await desk.shipped(edited.orderId)
        expect(await courier.findOrder(edited.reference)).toBeNull()

        const cancelled = await unheard()
        await operator.pressed(`/admin/orders/${cancelled.orderId}/cancel`)
        expect(await courier.findOrder(cancelled.reference)).toBeNull()

        const others = await unheard({ billing_phone: "9811111111", comment: undefined })
        errors.mockClear()
        await operator.pressed(`/admin/orders/${others.orderId}/cancel`)
        expect(await courier.findOrder(others.reference)).toMatchObject({ phone: "9811111111" })
        // Nothing there says whose it is, so the operator is asked to look.
        expect(reports()).toEqual([
          `courier_order_unknown order_id=${others.orderId} cause=Shiprocket has an order ${others.reference} that may be this one's: the store booked it, never had an answer, and can't tell from what Shiprocket says. It has no courier yet. Look at it there, and cancel it if it is this order's`,
        ])
      })

      it("keeps the courier when a change is opened while it is being booked, and the next press goes on with it", async () => {
        const orderId = await desk.placedCod()
        const courier = shiprocketClient()
        const label = courier.generateLabel.bind(courier)
        const meanwhile = jest
          .spyOn(courier, "generateLabel")
          .mockImplementationOnce(async (id) => {
            await beginOrderEditOrderWorkflow(container).run({ input: { order_id: orderId } })
            return label(id)
          })
        expect(await desk.ship(orderId)).toEqual({
          status: 400,
          message: expect.stringMatching(
            /^Order #\d+ has an edit that isn't finished, so its parcel isn't either\. The courier is booked as AK-\d+\. Confirm it or cancel it in Admin first, then press Resume shipment\.$/
          ),
        })
        meanwhile.mockRestore()
        await deleted(`/admin/order-edits/${orderId}`)
        const { reference } = await desk.shipped(orderId)
        expect(reference).toMatch(/^AK-\d+$/)
        expect(await desk.parcelsOf(orderId)).toEqual([`${reference} COD 1598 NEW`])
      })

      it("starts again with another courier when Medusa cancelled the first with the fulfilment it couldn't finish", async () => {
        const orderId = await desk.placedCod()
        const failing = jest
          .spyOn(container.resolve(ContainerRegistrationKeys.LINK), "create")
          .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
        expect((await desk.ship(orderId)).status).toBe(500)
        failing.mockRestore()
        const [row] = await desk.shipmentsOf(orderId)
        expect(row).toMatchObject({ stage: "cancelled", fulfillment_id: null })

        const { reference } = await desk.shipped(orderId)
        expect(reference).toMatch(/^AK-\d+-2$/)
        expect(await desk.parcelsOf(orderId)).toEqual([
          expect.stringMatching(/^AK-\d+ COD 1598 CANCELED$/),
          `${reference} COD 1598 NEW`,
        ])
        expect(await desk.documentsOf(orderId)).toEqual(["invoice issued 1598 cod"])
      })

      it("asks before it goes on with a courier that somebody cancelled meanwhile, and says so while Shiprocket can't be asked", async () => {
        const orderId = await desk.placedCod({ pin: PUNE })
        expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
        const [row] = await desk.shipmentsOf(orderId)
        const courier = shiprocketClient()
        const away = jest
          .spyOn(courier, "isCancelled")
          .mockRejectedValueOnce(
            new ShiprocketError("unavailable", "the courier API is unavailable (find_order)")
          )
        expect(await desk.ship(orderId)).toEqual({
          status: 400,
          message: `Shiprocket couldn't say whether the courier booked as ${row!.sr_order_ref} still stands: the courier API is unavailable (find_order). Press Resume shipment to try again.`,
        })
        away.mockRestore()

        await courier.cancelOrder(row!.sr_order_id!)
        expect((await desk.ship(orderId)).message).toMatch(/^Assigning the AWB failed/)
        const { reference } = await desk.shipped(orderId)
        expect(reference).toBe(`${row!.sr_order_ref}-2`)
        expect(await desk.parcelsOf(orderId)).toEqual([
          `${row!.sr_order_ref} COD 1598 CANCELED`,
          `${reference} COD 1598 NEW`,
        ])
      })

      it("and a refund of the order wait for each other, and each reads what the other left", async () => {
        const orderId = await desk.placedPrepaid()
        const courier = shiprocketClient()
        const label = courier.generateLabel.bind(courier)
        let refund: Awaited<ReturnType<typeof operator.refund>> | undefined
        const meanwhile = jest
          .spyOn(courier, "generateLabel")
          .mockImplementationOnce(async (id) => {
            refund = await refundOf(orderId, 1598)
            return label(id)
          })
        await desk.shipped(orderId)
        meanwhile.mockRestore()
        expect(refund).toMatchObject({
          status: 400,
          data: { message: expect.stringMatching(/nothing was done now/) },
        })
        expect((await refundOf(orderId, 200)).status).toBe(200)
        await eventsHaveRun()
        expect(await desk.documentsOf(orderId)).toEqual([
          "invoice issued 1598 razorpay",
          "credit_note issued 200 refund",
        ])

        const refunded = await desk.placedPrepaid()
        const release = await holdLock(container, `order-refunds:${refunded}`)
        const waits = desk.ship(refunded)
        await new Promise((resolve) => setTimeout(resolve, 1_500))
        expect(await desk.shipmentsOf(refunded)).toEqual([])
        await release()
        expect((await waits).status).toBe(200)
      })
    })
  },
})
