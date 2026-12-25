import {
  BUSINESS,
  OrderOperationsResponse,
  type OrderOperationsDTO,
  type ShipmentBodyInput,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { runSetupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { PIECE_PARCEL, catalogFixture, createPiece, type CatalogFixture } from "../helpers/catalog"
import {
  orderPlacer,
  shipOrder,
  type DeliveryPin,
  type Line,
  type OrderPlacer,
} from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { sentWith } from "../helpers/ses"
import { readCourierOrder, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, shopper } from "../helpers/shopper"

jest.setTimeout(600_000)

// Create shipment from Admin (04 T8.2, D.3, D.4, F.3; 03 §5.5): the booted
// backend ships orders placed through the store's own routes, by cash on
// delivery or paid at the Razorpay fake, through `POST
// /admin/orders/:id/shipments` against the Shiprocket fake, as the Order
// operations widget does. The invoice is issued first; the courier order
// carries its number; the AWB, the label and the tracking link are stored on
// the shipment row before Medusa's fulfilment is created with them in its
// labels. A failure at the AWB step resumes without a second invoice number
// or a second courier order; a consignment of ₹50,000 or more waits after
// the invoice for its e-way bill number; a cash-on-delivery shipment needs
// "Confirmed by phone"; the operator downloads the invoice PDF; and each
// refund of a prepaid order, by Cancel order or Refund on its payment, reads
// as Razorpay holds it now, or as Razorpay answered it while Razorpay is down.

const KOLKATA = "700029"
/** The fake fails the first AWB request of every shipment to this PIN. */
const PUNE = "411001"
const START = new Date("2026-10-06T06:00:00.000Z")
const EWAY_BILL = "331009876543"

// Every request to Razorpay goes to this stand-in. An order asks Shiprocket's stand-in about its
// delivery PIN code, and a shipment's calls go on to the fake Shiprocket, where the suite reads
// back what it was sent.
const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "shipment",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("creating a shipment from Admin", () => {
      let container: MedusaContainer
      let invoicing: InvoicingModuleService
      let logistics: LogisticsModuleService
      let storefront: Record<string, string>
      let admin: Record<string, string>
      let fixture: CatalogFixture
      let placer: OrderPlacer
      let owner: Record<string, string>
      let restoreClock: () => void
      let pieces = 0

      // Orders of the suite's account, delivered in Kolkata unless a case names another PIN code.
      const place = {
        placedCod: (lines: readonly Line[], pin: DeliveryPin = KOLKATA) =>
          placer.placedCod(lines, pin, owner),
        placedPrepaid: (lines: readonly Line[], pin: DeliveryPin = KOLKATA) =>
          placer.placedPrepaid(lines, pin, owner),
      }

      const piece = async (price: number) => {
        pieces += 1
        return createPiece(container, fixture, {
          handle: `shipment-piece-${pieces}`,
          title: `Kantha saree ${pieces}`,
          sku: `KANTHA-SAR-${String(pieces).padStart(3, "0")}`,
          price,
          stocked: 30,
        })
      }

      const operations = async (orderId: string) => {
        const response = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
        expect(response.status).toBe(200)
        return OrderOperationsResponse.parse(response.data)
      }

      /** The order's view, as the page of the shopper whose token `who` carries reads it. */
      const pageOf = async (orderId: string, who: Record<string, string>) => {
        const headers = { ...storefront, ...who }
        return (await api.get(`/store/customers/me/orders/${orderId}`, { headers })).data
      }

      /** Create shipment or Resume shipment, as the dialog posts it. */
      const ship = (orderId: string, body: Partial<ShipmentBodyInput> = {}) =>
        shipOrder(api, admin, orderId, body)

      const shipped = async (orderId: string, body: Partial<ShipmentBodyInput> = {}) => {
        const response = await ship(orderId, body)
        if (response.status !== 200) {
          throw new Error(`Create shipment answered ${response.status}: ${response.data?.message}`)
        }
        return OrderOperationsResponse.parse(response.data) as OrderOperationsDTO
      }

      /** An Admin press as the dashboard sends it, which must succeed. */
      const pressed = async (path: string, body: unknown = {}) => {
        const response = await api.post(path, body, { headers: admin, validateStatus: () => true })
        if (response.status !== 200) {
          throw new Error(`${path} answered ${response.status}: ${response.data?.message}`)
        }
      }

      /** The order's one payment: its id, and the refunds the provider recorded in its data. */
      const paymentOf = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["payment_collections.payments.id", "payment_collections.payments.data"],
          filters: { id: orderId },
        })
        const payment = data[0]?.payment_collections?.[0]?.payments?.[0]
        if (!payment) throw new Error(`order ${orderId} has no payment`)
        const recorded = (payment.data as { refunds?: { status: string }[] } | null)?.refunds
        return { id: payment.id, recorded: recorded ?? [] }
      }

      const invoicesOf = (orderId: string) =>
        invoicing.listTaxDocuments({ order_id: orderId, kind: "invoice" })

      /** The highest invoice sequence of the year, every status counted. */
      const highestSeq = async () =>
        (
          await invoicing.listTaxDocuments(
            { series: "AK", financial_year: "26-27" },
            { order: { seq: "DESC" }, take: 1, withDeleted: true }
          )
        )[0]?.seq ?? 0

      const orderOf = async (orderId: string) =>
        (
          await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: [
              "id",
              "display_id",
              "total",
              "metadata",
              "fulfillments.id",
              "fulfillments.provider_id",
              "fulfillments.data",
              "fulfillments.canceled_at",
              "fulfillments.labels.tracking_number",
              "fulfillments.labels.tracking_url",
              "fulfillments.labels.label_url",
            ],
            filters: { id: orderId },
          })
        ).data[0]!

      beforeAll(async () => {
        container = getContainer()
        invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
        logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
        restoreClock = overrideClock(() => START)
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        owner = await accountHolder(api, storefront)
        fixture = await catalogFixture(container)
      })

      afterAll(() => {
        restoreClock()
      })

      it("refuses a caller that is not signed in to Admin, on Order operations' read, its press and the documents", async () => {
        // Medusa authenticates every /admin route before it runs, so an
        // order that does not exist still answers 401, never 404.
        const order = "order_01T104NOTSIGNEDIN"
        const anonymous = { validateStatus: () => true }
        expect((await api.get(`/admin/orders/${order}/shipments`, anonymous)).status).toBe(401)
        expect((await shipOrder(api, {}, order)).status).toBe(401)
        expect((await api.get(`/admin/orders/${order}/documents/invoice`, anonymous)).status).toBe(
          401
        )
      })

      it("ships a cash-on-delivery order: the invoice first, the courier order with its number, the AWB, pickup and label on the shipment row, then the fulfilment with them in its labels", async () => {
        const saree = await piece(2499)
        const orderId = await place.placedCod([{ piece: saree }])

        const before = await operations(orderId)
        expect(before).toMatchObject({
          cancelled_at: null,
          payment: { method: "cod", razorpay_payment_id: null, refunds: [] },
          cod_confirmed_at: null,
          cod_confirmation_required: true,
          invoice: null,
          shipment: null,
          fulfilment: null,
          action: "create",
          parcel: PIECE_PARCEL,
          ewaybill_required: false,
        })
        expect(before.payment.attempt_id).toMatch(/^pa_/)

        const after = await shipped(orderId, { cod_confirmed: true })

        const [invoice] = await invoicesOf(orderId)
        const [row] = await logistics.listShipments({ order_id: orderId })
        const order = await orderOf(orderId)
        expect(row).toMatchObject({
          sr_order_ref: `AK-${order.display_id}`,
          stage: "label_ready",
          sr_order_id: expect.stringMatching(/^\d+$/),
          sr_shipment_id: expect.stringMatching(/^\d+$/),
          awb: expect.stringMatching(/^\d{12}$/),
          label_url: expect.stringMatching(/\.pdf$/),
          tracking_url: `https://shiprocket.co/tracking/${row!.awb}`,
          ewaybill_no: null,
          last_error: null,
        })

        // The courier order was created after the invoice: it carries its number.
        const sent = await readCourierOrder(row!.sr_order_id!)
        expect(sent).toMatchObject({
          order_id: `AK-${order.display_id}`,
          pickup_location: BUSINESS.shiprocket_pickup_location,
          invoice_number: invoice!.number,
          payment_method: "COD",
          billing_customer_name: "Asha",
          billing_pincode: KOLKATA,
          billing_state: "West Bengal",
          billing_country: "India",
          shipping_is_billing: true,
          order_items: [
            {
              name: "Kantha saree 1",
              sku: "KANTHA-SAR-001",
              units: 1,
              selling_price: 2499,
              tax: 5,
              hsn: "5208",
            },
          ],
          length: 30,
          breadth: 20,
          height: 5,
          weight: 0.4,
        })
        expect(sent).not.toHaveProperty("ewaybill_no")
        // What the courier collects is what the order charged.
        expect(Number(sent.sub_total) + Number(sent.shipping_charges)).toBe(Number(order.total))

        // The fulfilment is the one home of the AWB, the tracking link and the label from now on.
        expect(order.fulfillments).toEqual([
          expect.objectContaining({
            id: row!.fulfillment_id,
            provider_id: "shiprocket_shiprocket",
            canceled_at: null,
            data: expect.objectContaining({
              sr_order_id: row!.sr_order_id,
              sr_shipment_id: row!.sr_shipment_id,
              awb: row!.awb,
            }),
            labels: [
              expect.objectContaining({
                tracking_number: row!.awb,
                tracking_url: row!.tracking_url,
                label_url: row!.label_url,
              }),
            ],
          }),
        ])
        expect(order.metadata).toMatchObject({ cod_confirmed_at: START.toISOString() })

        expect(after).toMatchObject({
          cod_confirmed_at: START.toISOString(),
          cod_confirmation_required: false,
          invoice: { number: invoice!.number, status: "issued" },
          shipment: { stage: "label_ready", reference: `AK-${order.display_id}`, last_error: null },
          fulfilment: {
            awb: row!.awb,
            tracking_url: row!.tracking_url,
            label_url: row!.label_url,
            shipped_at: null,
            delivered_at: null,
          },
          action: null,
        })

        // A second press changes nothing: one invoice, one courier order, one fulfilment.
        const again = await shipped(orderId)
        expect(again).toEqual(after)
        expect(await invoicesOf(orderId)).toHaveLength(1)
        expect(await logistics.listShipments({ order_id: orderId })).toHaveLength(1)
        expect((await orderOf(orderId)).fulfillments).toHaveLength(1)
      })

      it("refuses a cash-on-delivery shipment without Confirmed by phone, before any invoice number is taken", async () => {
        const orderId = await place.placedCod([{ piece: await piece(1299) }])
        const seq = await highestSeq()

        const refused = await ship(orderId)
        expect(refused.status).toBe(400)
        expect(refused.data.message).toMatch(/Confirmed by phone/)
        expect(await invoicesOf(orderId)).toEqual([])
        expect(await highestSeq()).toBe(seq)
        expect(await logistics.listShipments({ order_id: orderId })).toEqual([])
        expect(await operations(orderId)).toMatchObject({
          cod_confirmed_at: null,
          cod_confirmation_required: true,
          action: "create",
        })

        // Once ticked, the confirmation is kept, and a resume need not tick it again.
        expect((await shipped(orderId, { cod_confirmed: true })).cod_confirmed_at).toBe(
          START.toISOString()
        )
      })

      it("ships an order in cash whose bag was first paid online and refunded as cash on delivery, and the shopper and the invoice read so too", async () => {
        const { email } = shopper()
        const asha = await accountHolder(api, storefront, email)
        const lines = [{ piece: await piece(1499) }]
        const orderId = await placer.paidAgain(container, lines, KOLKATA, asha, "cod", "processed")

        expect(await operations(orderId)).toMatchObject({
          payment: { method: "cod", razorpay_payment_id: null, refunds: [] },
          cod_confirmation_required: true,
        })
        const refused = await ship(orderId)
        expect(refused.status).toBe(400)
        expect(refused.data.message).toMatch(/Confirmed by phone/)

        await shipped(orderId, { cod_confirmed: true })
        const [row] = await logistics.listShipments({ order_id: orderId })
        const sent = await readCourierOrder(row!.sr_order_id!)
        expect(sent.payment_method).toBe("COD")
        expect(Number(sent.sub_total) + Number(sent.shipping_charges)).toBe(1598)

        expect(await invoicesOf(orderId)).toMatchObject([{ payment_method: "cod" }])
        expect(await pageOf(orderId, asha)).toMatchObject({
          payment_method: "cod",
          cod_confirmed_at: START.toISOString(),
          totals: { total_paise: 159_800 },
          refunds: [],
        })
        const [confirmation, ...others] = await sentWith(email, "order-confirmed")
        expect(others).toEqual([])
        expect(confirmation!.text).toContain("Cash on delivery. Pay ₹1,598 to the courier")
      })

      it("shows the payment that paid for the order, its amount and no refund, when the bag was first paid online and refunded and then paid online again", async () => {
        const lines = [{ piece: await piece(1499) }]
        const orderId = await placer.paidAgain(
          container,
          lines,
          KOLKATA,
          owner,
          "razorpay",
          "processed"
        )

        expect((await operations(orderId)).payment).toMatchObject({
          method: "razorpay",
          razorpay_payment_id: expect.stringMatching(/^pay_Again/),
          refunds: [],
        })
        expect(await pageOf(orderId, owner)).toMatchObject({
          payment_method: "razorpay",
          totals: { total_paise: 159_800 },
          refunds: [],
        })
      })

      it("refuses an order that no payment paid for, as a backend leaves it that died before the payment, with or without one that was given back, and writes nothing", async () => {
        const lines = [{ piece: await piece(1499) }]
        const bare = await place.placedCod(lines)
        const after = await placer.paidAgain(container, lines, KOLKATA, owner, "cod", "refused")
        await dbConnection.raw("delete from payment where provider_id = 'pp_cod_cod'")

        for (const orderId of [bare, after]) {
          const refused = await ship(orderId, { cod_confirmed: true })
          expect(refused.status).toBe(400)
          expect(refused.data.message).toMatch(
            /^Order #\d+ has no payment of its own, online or in cash, and is not shipped until it has one$/
          )
          expect(await invoicesOf(orderId)).toEqual([])
          expect(await logistics.listShipments({ order_id: orderId })).toEqual([])
        }
      })

      it("resumes after a failure at the AWB step without a second invoice number or a second courier order", async () => {
        const orderId = await place.placedCod([{ piece: await piece(1899) }], PUNE)

        const failed = await ship(orderId, { cod_confirmed: true })
        expect(failed.status).toBe(400)
        expect(failed.data.message).toMatch(/AWB/)
        expect(failed.data.message).toMatch(/No courier has capacity/)

        const [invoice] = await invoicesOf(orderId)
        const seq = await highestSeq()
        expect(invoice!.seq).toBe(seq)
        const [stopped] = await logistics.listShipments({ order_id: orderId })
        expect(stopped).toMatchObject({
          stage: "order_created",
          awb: null,
          last_error: expect.stringMatching(/AWB.*No courier has capacity/),
        })
        expect(await operations(orderId)).toMatchObject({
          invoice: { number: invoice!.number },
          shipment: { stage: "order_created", last_error: expect.stringMatching(/AWB/) },
          fulfilment: null,
          action: "resume",
        })

        const resumed = await shipped(orderId)
        expect(resumed).toMatchObject({
          invoice: { number: invoice!.number },
          shipment: { stage: "label_ready", last_error: null },
          action: null,
        })
        expect(await invoicesOf(orderId)).toHaveLength(1)
        expect(await highestSeq()).toBe(seq)
        const rows = await logistics.listShipments({ order_id: orderId })
        expect(rows).toHaveLength(1)
        expect(rows[0]).toMatchObject({
          sr_order_id: stopped!.sr_order_id,
          awb: expect.stringMatching(/^\d{12}$/),
        })
      })

      it("holds a consignment of ₹50,000 or more after its invoice until the e-way bill number is entered, and ships one below it without", async () => {
        const below = await place.placedPrepaid([{ piece: await piece(49_999) }])
        expect(await operations(below.order_id)).toMatchObject({
          payment: { method: "razorpay", razorpay_payment_id: expect.stringMatching(/^pay_/) },
          ewaybill_required: false,
        })
        expect(await shipped(below.order_id)).toMatchObject({ shipment: { stage: "label_ready" } })

        const { order_id } = await place.placedPrepaid([{ piece: await piece(50_000) }])
        expect(await operations(order_id)).toMatchObject({ ewaybill_required: true })

        // Prepaid needs no phone confirmation; the invoice is issued, then it stops.
        const waiting = await shipped(order_id)
        const [invoice] = await invoicesOf(order_id)
        expect(waiting).toMatchObject({
          invoice: { number: invoice!.number },
          shipment: { stage: "draft", ewaybill_no: null },
          fulfilment: null,
          action: "resume",
          ewaybill_required: true,
        })
        const [held] = await logistics.listShipments({ order_id })
        expect(held!.sr_order_id).toBeNull()

        const resumed = await shipped(order_id, { ewaybill_no: EWAY_BILL })
        expect(resumed).toMatchObject({
          invoice: { number: invoice!.number },
          shipment: { stage: "label_ready", ewaybill_no: EWAY_BILL },
        })
        const [row] = await logistics.listShipments({ order_id })
        expect(await readCourierOrder(row!.sr_order_id!)).toMatchObject({
          invoice_number: invoice!.number,
          ewaybill_no: EWAY_BILL,
          payment_method: "Prepaid",
        })
        expect(await invoicesOf(order_id)).toHaveLength(1)
      })

      it("cancels the courier order when the operator cancels the fulfilment, and a shipment created again is AK-<order>-2 on the same invoice", async () => {
        const orderId = await place.placedCod([{ piece: await piece(999) }])
        await shipped(orderId, { cod_confirmed: true })
        const [first] = await logistics.listShipments({ order_id: orderId })

        const cancelled = await api.post(
          `/admin/orders/${orderId}/fulfillments/${first!.fulfillment_id}/cancel`,
          {},
          { headers: admin, validateStatus: () => true }
        )
        expect(cancelled.status).toBe(200)
        expect((await readCourierOrder(first!.sr_order_id!)).status).toBe("CANCELED")
        expect(await operations(orderId)).toMatchObject({ fulfilment: null, action: "create" })

        const again = await shipped(orderId)
        const order = await orderOf(orderId)
        expect(again).toMatchObject({
          shipment: { stage: "label_ready", reference: `AK-${order.display_id}-2` },
          action: null,
        })
        const rows = await logistics.listShipments(
          { order_id: orderId },
          { order: { created_at: "ASC" } }
        )
        expect(rows.map((row) => row.sr_order_ref)).toEqual([
          `AK-${order.display_id}`,
          `AK-${order.display_id}-2`,
        ])
        expect(rows[1]!.awb).not.toBe(first!.awb)
        expect(await invoicesOf(orderId)).toHaveLength(1)
        expect((await readCourierOrder(rows[1]!.sr_order_id!)).invoice_number).toBe(
          (await invoicesOf(orderId))[0]!.number
        )
      })

      it("answers when the operator cancelled an unshipped cash-on-delivery order, with no shipment to create", async () => {
        const orderId = await place.placedCod([{ piece: await piece(1099) }])
        expect(await operations(orderId)).toMatchObject({ cancelled_at: null, action: "create" })

        await pressed(`/admin/orders/${orderId}/cancel`)

        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["canceled_at"],
          filters: { id: orderId },
        })
        const canceledAt = data[0]!.canceled_at
        expect(canceledAt).toBeTruthy()
        expect(await operations(orderId)).toMatchObject({
          cancelled_at: new Date(canceledAt as string | Date).toISOString(),
          cod_confirmation_required: true,
          shipment: null,
          action: null,
        })
      })

      it("serves the operator the order's invoice as a PDF, and nothing for a document the order does not have", async () => {
        const orderId = await place.placedCod([{ piece: await piece(1499) }])
        const none = await api.get(`/admin/orders/${orderId}/documents/invoice`, {
          headers: admin,
          validateStatus: () => true,
        })
        expect(none.status).toBe(404)

        await shipped(orderId, { cod_confirmed: true })
        const [invoice] = await invoicesOf(orderId)
        const pdf = await api.get(`/admin/orders/${orderId}/documents/invoice`, {
          headers: admin,
          responseType: "arraybuffer",
        })
        expect(pdf.status).toBe(200)
        expect(pdf.headers["content-type"]).toBe("application/pdf")
        expect(pdf.headers["content-disposition"]).toMatch(/^inline;/)
        expect(pdf.headers["content-disposition"]).toContain(
          `${invoice!.number.replaceAll("/", "-")}.pdf`
        )
        // unpdf ships ES modules only, which the CommonJS tests load with import().
        const { extractText } = await import("unpdf")
        const { text } = await extractText(new Uint8Array(pdf.data), { mergePages: true })
        expect(text).toContain(invoice!.number)
        expect(text).toContain("Reverse charge No")

        const creditNote = await api.get(`/admin/orders/${orderId}/documents/credit_note`, {
          headers: admin,
          validateStatus: () => true,
        })
        expect(creditNote.status).toBe(404)
        const unknown = await api.get(`/admin/orders/${orderId}/documents/label`, {
          headers: admin,
          validateStatus: () => true,
        })
        expect(unknown.status).toBe(400)
      })

      it("reads a refund of Cancel order as Razorpay holds it now, processed with its ARN, not as Razorpay answered when it was made", async () => {
        const placed = await place.placedPrepaid([{ piece: await piece(1199) }])

        // Cancel order refunds the captured payment in full (runbook 7.1), and
        // Razorpay answers the refund pending.
        await pressed(`/admin/orders/${placed.order_id}/cancel`)
        expect((await paymentOf(placed.order_id)).recorded).toMatchObject([{ status: "pending" }])

        const { payment } = await operations(placed.order_id)
        const [refund] = razorpay.refundsOf(placed.razorpay_order_id)
        expect(refund!.acquirer_data.arn).toMatch(/^\d{14}$/)
        expect(payment.refunds).toEqual([
          {
            amount_paise: placed.charged,
            status: "processed",
            utr_or_arn: refund!.acquirer_data.arn,
          },
        ])
      })

      it("reads a refund on the payment that Razorpay failed after taking it as failed", async () => {
        const placed = await place.placedPrepaid([{ piece: await piece(1299) }])
        razorpay.refundMode(placed.razorpay_order_id, "failed")

        await pressed(`/admin/payments/${(await paymentOf(placed.order_id)).id}/refund`, {
          amount: 500,
        })

        expect((await operations(placed.order_id)).payment.refunds).toEqual([
          { amount_paise: 50_000, status: "failed", utr_or_arn: null },
        ])
      })

      it("reads a refund as Razorpay answered when it was made while Razorpay does not answer, and as it holds it now once it does", async () => {
        const placed = await place.placedPrepaid([{ piece: await piece(1399) }])
        await pressed(`/admin/payments/${(await paymentOf(placed.order_id)).id}/refund`, {
          amount: 500,
        })

        razorpay.outage(placed.razorpay_order_id, "down")
        expect((await operations(placed.order_id)).payment.refunds).toEqual([
          { amount_paise: 50_000, status: "pending", utr_or_arn: null },
        ])

        razorpay.outage(placed.razorpay_order_id, "up")
        const { payment } = await operations(placed.order_id)
        const [refund] = razorpay.refundsOf(placed.razorpay_order_id)
        expect(payment.refunds).toEqual([
          { amount_paise: 50_000, status: "processed", utr_or_arn: refund!.acquirer_data.arn },
        ])
      })
    })
  },
})
