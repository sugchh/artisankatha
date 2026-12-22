import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  financialYear,
  istDate,
  istMonth,
  OrderOperationsResponse,
  type Paise,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { now, overrideClock } from "../../src/lib/clock"
import { notifyOrderCancelled, notifyRefunds } from "../../src/lib/order-notifications"
import { correctTaxDocuments } from "../../src/lib/tax-corrections"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import type { TaxDocumentSeries } from "../../src/modules/invoicing/numbering"
import { creditNoteSnapshot } from "../../src/modules/invoicing/credit-note"
import { invoiceParties, printableInvoice } from "../../src/modules/invoicing/document"
import { REGISTER_COLUMNS, registerOptions } from "../../src/modules/invoicing/register"
import { runGstRegister } from "../../src/scripts/gst-register"
import { runSetupStore } from "../../src/scripts/setup-store"
import { correctedLine, runTaxCorrections } from "../../src/scripts/tax-corrections"
import { cancelInvoiceWorkflow } from "../../src/workflows/invoicing/cancel-invoice"
import { issueCreditNoteWorkflow } from "../../src/workflows/invoicing/issue-credit-note"
import { issueInvoiceWorkflow } from "../../src/workflows/invoicing/issue-invoice"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"
import { tryAgainNow } from "../helpers/events"
import {
  capturedOnDelivery,
  orderPlacer,
  shipOrder,
  type DeliveryPin,
  type Line,
  type OrderPlacer,
} from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { eventually, sentWith } from "../helpers/ses"
import { courierScan, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(600_000)

// Credit notes and cancelled invoices (04 T8.4, C.4, D.4 `invoice-credit-note`,
// D.8; 03 §3.2.4, §5.5): the booted backend corrects the tax documents of
// orders placed through the store's own routes and shipped through the Order
// operations widget's route against the Shiprocket fake, when the operator
// refunds, takes a return or cancels through Admin's own routes, and Medusa's
// own events reach the `invoice-credit-note` subscriber. A refund issues one
// credit note however often its event is handled; a return to origin issues
// one for cash on delivery, with no refund (Medusa's return cancels its
// payment), and one for a prepaid order, on its refund, with reason `rto`,
// and puts the piece back in stock; an
// invoiced order cancelled before its goods leave gets its invoice cancelled
// and no credit note in the invoice's month, and in a later month one credit
// note for the whole invoice, reason `cancellation`, its invoice still issued
// (ADR-238); and credit-note numbers run consecutively in their own series
// under concurrent issues.
//
// In this store (ADR 0144): each order is placed by an account of its own, as each of the old
// store's orders had an email of its own, and its emails are read from the fake SES by their
// template, sent to the account's email (ADR 0139). Razorpay's stand-in takes the online refunds,
// and the courier's scans come from the fake Shiprocket. A correction that fails is read from the
// container's logger, as the line `tax_correction_failed` on each try of its event, and from Sentry
// on the last alone (ADR 0150, ADR 0164). Cases of the store's own cover that line, a piece received
// damaged, an order cancelled after a refund's note, the tax-corrections script after a failure, and
// Order operations' list of notes.

const KOLKATA = "700029"
const MUMBAI = "400001"
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Every request to Razorpay goes to this stand-in, for the prepaid orders and their refunds. An
// order asks Shiprocket's stand-in about its delivery PIN code, and a shipment's calls and the
// courier's scans go on to the fake Shiprocket.
const razorpay = standInRazorpay()
standInShiprocket()

/** An order as the suite reads it through Query: typed by hand, as the check runs without Medusa's generated types too. */
type OrderRow = Readonly<{
  display_id?: unknown
  customer?: Readonly<{ email?: string | null }> | null
  items?: readonly (Readonly<{ id: string; detail?: { quantity?: unknown } | null }> | null)[]
  payment_collections?: readonly (Readonly<{
    payments?: readonly (Readonly<{
      id: string
      captured_at?: unknown
      refunds?: readonly (Readonly<{ id: string }> | null)[] | null
    }> | null)[]
  }> | null)[]
}>

medusaIntegrationTestRunner({
  moduleName: "credit-note",
  testSuite: ({ api, getContainer }) => {
    describe("correcting an order's tax documents", () => {
      let container: MedusaContainer
      let invoicing: InvoicingModuleService
      let logistics: LogisticsModuleService
      let warehouseId: string
      let rtoReasonId: string
      let admin: Record<string, string>
      let storefront: Record<string, string>
      let fixture: CatalogFixture
      let place: OrderPlacer
      let errors: jest.SpyInstance
      let sentry: ReturnType<typeof recordSentry>
      let pieces = 0

      /** A piece of its own for each order, at the price given. */
      const piece = async (price = 1499) => {
        pieces += 1
        return createPiece(container, fixture, {
          handle: `credit-piece-${pieces}`,
          title: `Kantha stole ${pieces}`,
          sku: `KANTHA-STL-${String(pieces).padStart(3, "0")}`,
          price,
          stocked: 5,
        })
      }

      /** A new account, as Register makes it: the header that carries its token. */
      const buyer = () => accountHolder(api, storefront)

      /** A cash-on-delivery order placed by an account of its own, unless one is given: its id. */
      const placedCod = async (
        lines: readonly Line[],
        pin: DeliveryPin,
        owner?: Record<string, string>
      ) => place.placedCod(lines, pin, owner ?? (await buyer()))

      /** An order paid at Razorpay's stand-in by an account of its own: its id and Razorpay's. */
      const placedPrepaid = async (lines: readonly Line[], pin: DeliveryPin) =>
        place.placedPrepaid(lines, pin, await buyer())

      /** An Admin request as the dashboard sends it, which must succeed. */
      const operator = async (path: string, body: unknown = {}) => {
        const response = await api.post(path, body, {
          headers: admin,
          validateStatus: () => true,
        })
        if (response.status !== 200) {
          throw new Error(`${path} answered ${response.status}: ${response.data?.message}`)
        }
        return response.data
      }

      /** Create shipment through the widget's route: the invoice, then the courier booked; the parcel's AWB. */
      const createShipment = async (orderId: string) => {
        const response = await shipOrder(api, admin, orderId, { cod_confirmed: true })
        if (response.status !== 200) {
          throw new Error(`Create shipment answered ${response.status}: ${response.data?.message}`)
        }
        const [row] = await logistics.listShipments({ order_id: orderId })
        return { awb: row!.awb!, fulfillment_id: row!.fulfillment_id! }
      }

      /** The courier scans the parcel, and Shiprocket's webhook for the scan reaches the store. */
      const scanned = async (awb: string, status: string) => {
        const token = process.env.SHIPROCKET_WEBHOOK_TOKEN
        if (!token) throw new Error("setup.js sets SHIPROCKET_WEBHOOK_TOKEN before any suite")
        const response = await api.post(
          "/webhooks/courier-events",
          await courierScan(awb, status),
          {
            headers: { "x-api-key": token },
            validateStatus: () => true,
          }
        )
        expect(response.status).toBe(200)
      }

      /** The parcel leaves with the courier and comes back undelivered. */
      const returnedToOrigin = async (awb: string) => {
        await scanned(awb, "PICKED UP")
        // Shiprocket's timestamps count whole seconds: the next scan is a later one.
        await sleep(1_100)
        await scanned(awb, "RTO DELIVERED")
      }

      /** The order as Query reads it. */
      const orderRow = async (orderId: string, fields: string[]) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields,
          filters: { id: orderId },
        })
        return data[0] as unknown as OrderRow | undefined
      }

      /**
       * Admin's own Create return for every piece of the order with the
       * reason given (runbook item 6 gives `rto`), then Receive return,
       * restocking each piece at the warehouse; the return's id.
       */
      const receiveReturn = async (orderId: string, reasonId: string) => {
        const order = await orderRow(orderId, ["items.id", "items.detail.quantity"])
        // An order item's quantities live on its detail (ADR-131).
        const items = (order?.items ?? []).map((item) => ({
          id: item!.id,
          quantity: Number(item!.detail?.quantity),
        }))
        const created = await operator("/admin/returns", {
          order_id: orderId,
          location_id: warehouseId,
        })
        const returnId: string = created.return.id
        await operator(`/admin/returns/${returnId}/request-items`, {
          items: items.map((item) => ({ ...item, reason_id: reasonId })),
        })
        await operator(`/admin/returns/${returnId}/request`)
        await operator(`/admin/returns/${returnId}/receive`)
        await operator(`/admin/returns/${returnId}/receive-items`, { items })
        await operator(`/admin/returns/${returnId}/receive/confirm`)
        return returnId
      }

      /** The piece's stock at the warehouse. */
      const stockOf = async (piece: CreatedPiece) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "inventory_level",
          fields: ["stocked_quantity"],
          filters: { inventory_item_id: piece.inventory_item_id, location_id: warehouseId },
        })
        return Number(data[0]?.stocked_quantity)
      }

      /** The highest sequence of a series in the current financial year, every status counted; 0 before the first. */
      const highestSeq = async (series: TaxDocumentSeries) =>
        (
          await invoicing.listTaxDocuments(
            { series, financial_year: financialYear(now()) },
            { order: { seq: "DESC" }, take: 1, withDeleted: true }
          )
        )[0]?.seq ?? 0

      const documentsOf = (orderId: string, kind: "invoice" | "credit_note") =>
        invoicing.listTaxDocuments({ order_id: orderId, kind }, { order: { seq: "ASC" } })

      /** The order's one payment, in whichever of its collections holds it. */
      const paymentOf = async (orderId: string) => {
        const order = await orderRow(orderId, [
          "payment_collections.payments.id",
          "payment_collections.payments.refunds.id",
        ])
        const payment = (order?.payment_collections ?? [])
          .flatMap((collection) => collection?.payments ?? [])
          .find(Boolean)
        if (!payment) throw new Error(`order ${orderId} has no payment`)
        return { id: payment.id, refunds: (payment.refunds ?? []).map((refund) => refund!.id) }
      }

      /** A document's PDF as the Order operations widget downloads it, its text as a reader extracts it. */
      const documentText = async (orderId: string, kind: string, number?: string) => {
        const query = number ? `?number=${encodeURIComponent(number)}` : ""
        const response = await api.get(`/admin/orders/${orderId}/documents/${kind}${query}`, {
          headers: admin,
          responseType: "arraybuffer",
          validateStatus: () => true,
        })
        expect([response.status, response.headers["content-type"]]).toEqual([
          200,
          "application/pdf",
        ])
        // unpdf ships ES modules only, which the CommonJS tests load with import().
        const { extractText } = await import("unpdf")
        const { text } = await extractText(new Uint8Array(response.data), { mergePages: true })
        return text.replace(/\s+/g, " ")
      }

      /** The email of the account that placed the order, where its emails go, and the order's number. */
      const shopperOf = async (orderId: string) => {
        const order = await orderRow(orderId, ["display_id", "customer.email"])
        return { email: String(order?.customer?.email), display_id: Number(order?.display_id) }
      }

      /** The emails the fake SES took for an address from one template. */
      const emailsTo = (address: string, template: "order-cancelled" | "refund-initiated") =>
        sentWith(address, template)

      /** Today's GST register in IST, written as the operator writes it, with its rows by column. */
      const todaysRegister = async () => {
        const today = istDate(now())
        const out = path.join(tmpdir(), `gst-register-${randomUUID()}.csv`)
        const written = await runGstRegister(
          container,
          registerOptions(["--from", today, "--to", today, "--out", out], now())
        )
        const [header, ...lines] = (await readFile(out, "utf8")).trimEnd().split("\r\n")
        expect(header).toBe(REGISTER_COLUMNS.join(","))
        // No value here holds a comma or a quote, so a plain split reads the file.
        const rows = lines.map((line) =>
          Object.fromEntries(
            line.split(",").map((value, index) => [REGISTER_COLUMNS[index], value])
          )
        )
        return { written, rows }
      }

      /** Admin's own Refund on the order's payment, an amount in rupees. */
      const refund = async (orderId: string, amount: number, note?: string) => {
        const { id } = await paymentOf(orderId)
        await operator(`/admin/payments/${id}/refund`, { amount, ...(note ? { note } : {}) })
      }

      /** The logger's `tax_correction_failed` lines for an order. */
      const correctionFailures = (orderId: string) =>
        errors.mock.calls
          .map(([line]) => String(line))
          .filter((line) => line.startsWith(`tax_correction_failed order_id=${orderId} `))

      /**
       * Runs the next try of a payment's refund event now, as its last: the store's clock stands 127
       * minutes on while it runs, until the order has this many failed corrections in the log.
       */
      const lastTryOfRefund = async (orderId: string, failures: number) => {
        const { id } = await paymentOf(orderId)
        const restoreClock = overrideClock(() => new Date(Date.now() + 127 * 60_000))
        try {
          await tryAgainNow(container, "payment.refunded", { id })
          await eventually(async () => correctionFailures(orderId).length === failures)
        } finally {
          restoreClock()
        }
      }

      beforeAll(async () => {
        container = getContainer()
        invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
        logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        sentry = recordSentry()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        admin = await signInOperator(container, api)
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        storefront = { "x-publishable-api-key": String(publishableKey) }
        place = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        fixture = await catalogFixture(container)
        warehouseId = fixture.warehouse_id
        const { data: reasons } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "return_reason", fields: ["id"], filters: { value: "rto" } })
        rtoReasonId = reasons[0]!.id
      })

      afterAll(async () => {
        errors.mockRestore()
        await sentry.close()
      })

      it("issues exactly one credit note for a refund, reason refund, however often its event is handled", async () => {
        const { order_id } = await placedPrepaid([{ piece: await piece() }], KOLKATA)
        await createShipment(order_id)
        const [invoice] = await documentsOf(order_id, "invoice")

        await refund(order_id, 500)
        await eventually(async () => (await documentsOf(order_id, "credit_note")).length === 1)

        const [refundId] = (await paymentOf(order_id)).refunds
        const [note] = await documentsOf(order_id, "credit_note")
        expect(note).toMatchObject({
          kind: "credit_note",
          series: "AKCN",
          status: "issued",
          invoice_id: invoice!.id,
          order_display_id: invoice!.order_display_id,
          payment_method: "razorpay",
          reason: "refund",
          refund_ref: refundId,
          place_of_supply_code: invoice!.place_of_supply_code,
          supply_type: "intra_state",
          totals: expect.objectContaining({ total_paise: 50_000 }),
        })
        expect(note!.number).toMatch(/^AKCN\/\d{2}-\d{2}\/\d{5}$/)
        const pdf = await documentText(order_id, "credit_note")
        expect(pdf).toContain(`Credit note number ${note!.number}`)
        expect(pdf).toContain(`Original invoice ${invoice!.number} of`)
        expect(pdf).toContain("Reason Refund")
        expect(pdf).toContain("Total ₹500")
        expect(await documentText(order_id, "credit_note", note!.number)).toContain(note!.number)

        // The shopper hears of the refund once.
        const { email, display_id } = await shopperOf(order_id)
        const refundEmails = () => emailsTo(email, "refund-initiated")
        await eventually(async () => (await refundEmails()).length === 1)
        const [message] = await refundEmails()
        expect(message!.subject).toBe(`We've started your ₹500 refund for order AK-${display_id}`)
        expect(message!.text).toContain(
          `We've started a ₹500 refund for order AK-${display_id}, back to the account you paid from. It should reach you within 5 to 7 working days, often sooner.`
        )

        // Medusa's bus may hand the event over again: the refund keeps its
        // one note and its one email.
        await correctTaxDocuments(container, order_id, { event: "refunded" })
        await correctTaxDocuments(container, order_id, { event: "refunded" })
        const { id: paymentId } = await paymentOf(order_id)
        await notifyRefunds(container, paymentId)
        await notifyRefunds(container, paymentId)
        await sleep(1_000)
        expect(await documentsOf(order_id, "credit_note")).toHaveLength(1)
        expect(await refundEmails()).toHaveLength(1)
      })

      it("issues one credit note, reason rto, and no refund for a cash-on-delivery order returned to origin, and restocks the piece", async () => {
        const stole = await piece()
        const orderId = await placedCod([{ piece: stole }], KOLKATA)
        const { awb } = await createShipment(orderId)
        await returnedToOrigin(awb)
        const [invoice] = await documentsOf(orderId, "invoice")
        const stocked = await stockOf(stole)

        const returnId = await receiveReturn(orderId, rtoReasonId)
        await eventually(async () => (await documentsOf(orderId, "credit_note")).length === 1)
        const [note] = await documentsOf(orderId, "credit_note")
        expect(note).toMatchObject({
          reason: "rto",
          refund_ref: returnId,
          invoice_id: invoice!.id,
          payment_method: "cod",
          // Nobody paid: the whole invoice, delivery included, is taken back.
          totals: invoice!.totals,
        })
        expect(await stockOf(stole)).toBe(stocked + 1)
        expect((await paymentOf(orderId)).refunds).toEqual([])
        expect(await emailsTo((await shopperOf(orderId)).email, "refund-initiated")).toEqual([])

        // Medusa's own return confirmation cancels the authorised payment, so
        // Admin offers no Capture, and opens a collection for the ₹99 of
        // delivery a return does not give back, which nobody will pay
        // (runbook 6.1, ADR-133).
        const { data } = await api.get(
          `/admin/orders/${orderId}?fields=payment_status,summary,*payment_collections,*payment_collections.payments`,
          { headers: admin }
        )
        expect(data.order.payment_collections).toEqual([
          expect.objectContaining({
            status: "canceled",
            payments: [
              expect.objectContaining({ captured_at: null, canceled_at: expect.any(String) }),
            ],
          }),
          expect.objectContaining({ status: "not_paid", amount: 99, payments: [] }),
        ])
        expect(data.order).toMatchObject({
          payment_status: "not_paid",
          summary: expect.objectContaining({ pending_difference: 99 }),
        })

        await correctTaxDocuments(container, orderId, {
          event: "return_received",
          return_id: returnId,
        })
        expect(await documentsOf(orderId, "credit_note")).toHaveLength(1)
      })

      it("issues exactly one credit note, reason rto, for a prepaid order returned to origin, on its refund, and restocks the piece", async () => {
        const stole = await piece()
        const { order_id: orderId } = await placedPrepaid([{ piece: stole }], KOLKATA)
        const { awb } = await createShipment(orderId)
        await returnedToOrigin(awb)
        const [invoice] = await documentsOf(orderId, "invoice")
        const stocked = await stockOf(stole)

        const returnId = await receiveReturn(orderId, rtoReasonId)
        // A paid order's return waits for its refund.
        await sleep(2_000)
        expect(await documentsOf(orderId, "credit_note")).toEqual([])
        expect(await stockOf(stole)).toBe(stocked + 1)

        const total = (invoice!.totals as { total_paise: number }).total_paise
        await refund(orderId, total / 100)
        await eventually(async () => (await documentsOf(orderId, "credit_note")).length === 1)
        const [refundId] = (await paymentOf(orderId)).refunds
        const [note] = await documentsOf(orderId, "credit_note")
        expect(note).toMatchObject({
          reason: "rto",
          refund_ref: refundId,
          payment_method: "razorpay",
          totals: invoice!.totals,
        })

        const { email } = await shopperOf(orderId)
        await eventually(async () => (await emailsTo(email, "refund-initiated")).length === 1)

        await correctTaxDocuments(container, orderId, {
          event: "return_received",
          return_id: returnId,
        })
        await correctTaxDocuments(container, orderId, { event: "refunded" })
        expect(await documentsOf(orderId, "credit_note")).toHaveLength(1)
      })

      it("cancels the invoice of an order cancelled before its goods leave, keeping its number, and issues no credit note for the cancel's refund", async () => {
        const { order_id: orderId } = await placedPrepaid([{ piece: await piece() }], KOLKATA)
        const { fulfillment_id } = await createShipment(orderId)
        const [issued] = await documentsOf(orderId, "invoice")

        // The cancellation rule (04 D.4): the Shiprocket order is cancelled
        // with the fulfilment, then the order in Admin, which refunds the
        // captured payment.
        await operator(`/admin/orders/${orderId}/fulfillments/${fulfillment_id}/cancel`)
        await operator(`/admin/orders/${orderId}/cancel`)

        await eventually(
          async () => (await documentsOf(orderId, "invoice"))[0]?.status === "cancelled"
        )
        const [cancelled] = await documentsOf(orderId, "invoice")
        expect(cancelled).toMatchObject({
          id: issued!.id,
          number: issued!.number,
          seq: issued!.seq,
        })
        const pdf = await documentText(orderId, "invoice")
        expect(pdf).toContain("Status Cancelled")
        expect(pdf).toContain(`Invoice number ${issued!.number}`)
        expect((await paymentOf(orderId)).refunds).toHaveLength(1)

        // The shopper hears of the cancellation and its refund once, and of
        // no refund of its own: the cancel's refund raises no refund event.
        const { email, display_id } = await shopperOf(orderId)
        const cancelledEmails = () => emailsTo(email, "order-cancelled")
        await eventually(async () => (await cancelledEmails()).length === 1)
        const [message] = await cancelledEmails()
        expect(message!.subject).toBe(`We've cancelled your order AK-${display_id}`)
        // ₹1,499 and ₹99 of delivery, all refunded by the cancel.
        expect(message!.text).toContain(
          "We've started a refund of everything you paid, ₹1,598, back to the account you paid from."
        )

        await correctTaxDocuments(container, orderId, { event: "refunded" })
        await correctTaxDocuments(container, orderId, { event: "canceled" })
        await notifyOrderCancelled(container, orderId)
        await notifyOrderCancelled(container, orderId)
        await notifyRefunds(container, (await paymentOf(orderId)).id)
        await sleep(1_000)
        expect(await documentsOf(orderId, "credit_note")).toEqual([])
        expect((await documentsOf(orderId, "invoice"))[0]?.status).toBe("cancelled")
        expect(await cancelledEmails()).toHaveLength(1)
        expect(await emailsTo(email, "refund-initiated")).toEqual([])
      })

      it("keeps the invoice of an earlier month issued when its order is cancelled before its goods leave, and credits the whole of it once, reason cancellation", async () => {
        const { order_id: orderId } = await placedPrepaid([{ piece: await piece() }], KOLKATA)
        // Invoiced forty days back, in an earlier IST month, whose GSTR-1 may
        // already report it; Create shipment then finds the invoice issued.
        const restoreClock = overrideClock(() => new Date(Date.now() - 40 * 86_400_000))
        try {
          await issueInvoiceWorkflow(container).run({ input: { order_id: orderId } })
        } finally {
          restoreClock()
        }
        const { fulfillment_id } = await createShipment(orderId)
        const [invoice] = await documentsOf(orderId, "invoice")
        expect(istMonth(new Date(invoice!.issued_at)) < istMonth(now())).toBe(true)

        await operator(`/admin/orders/${orderId}/fulfillments/${fulfillment_id}/cancel`)
        await operator(`/admin/orders/${orderId}/cancel`)

        await eventually(async () => (await documentsOf(orderId, "credit_note")).length === 1)
        const [note] = await documentsOf(orderId, "credit_note")
        expect(note).toMatchObject({
          status: "issued",
          invoice_id: invoice!.id,
          reason: "cancellation",
          refund_ref: orderId,
          payment_method: "razorpay",
          // The goods never left: the whole invoice, delivery included, is taken back.
          shipping: expect.objectContaining({ line_total_paise: 9_900 }),
          totals: invoice!.totals,
        })
        expect((await documentsOf(orderId, "invoice"))[0]).toMatchObject({
          id: invoice!.id,
          number: invoice!.number,
          status: "issued",
        })
        const pdf = await documentText(orderId, "credit_note")
        expect(pdf).toContain("Reason Order cancelled")
        expect(pdf).toContain(`Original invoice ${invoice!.number} of`)
        expect(pdf).toContain("Total ₹1,598")
        expect(await documentText(orderId, "invoice")).not.toContain("Status Cancelled")

        // The cancelled email stays as it is.
        const { email } = await shopperOf(orderId)
        const cancelledEmails = () => emailsTo(email, "order-cancelled")
        await eventually(async () => (await cancelledEmails()).length === 1)
        expect((await cancelledEmails())[0]!.text).toContain(
          "We've started a refund of everything you paid, ₹1,598, back to the account you paid from."
        )

        // The cancellation, and a refund event of the cancelled order, handled again.
        await correctTaxDocuments(container, orderId, { event: "canceled" })
        await correctTaxDocuments(container, orderId, { event: "refunded" })
        await sleep(1_000)
        expect(await documentsOf(orderId, "credit_note")).toHaveLength(1)
        expect((await documentsOf(orderId, "invoice"))[0]?.status).toBe("issued")

        // Today's register lists the note, a row for the stole and one for
        // delivery, against the invoice its own month's register listed.
        const { rows } = await todaysRegister()
        expect(rows.some((row) => row.number === invoice!.number)).toBe(false)
        expect(
          rows
            .filter((row) => row.number === note!.number)
            .map((row) => [row.kind, row.status, row.invoice, row.reason, row.total])
        ).toEqual([
          ["credit_note", "issued", invoice!.number, "cancellation", "1499.00"],
          ["credit_note", "issued", invoice!.number, "cancellation", "99.00"],
        ])
      })

      it("numbers concurrent credit notes consecutively in their own series, one per refund, in 16 characters at most", async () => {
        const stole = await piece()
        const owner = await buyer()
        const orders: string[] = []
        for (let index = 0; index < 4; index += 1) {
          const orderId = await placedCod([{ piece: stole }], KOLKATA, owner)
          await issueInvoiceWorkflow(container).run({ input: { order_id: orderId } })
          orders.push(orderId)
        }
        const [notesBefore, invoicesBefore] = [await highestSeq("AKCN"), await highestSeq("AK")]

        // Two refunds of each order, each handled twice at once: sixteen
        // issues racing for the series' lock.
        const issue = (orderId: string, ref: string) =>
          issueCreditNoteWorkflow(container)
            .run({
              input: {
                order_id: orderId,
                ref,
                reason: "refund",
                request: { kind: "refund", amount_paise: 10_000 as Paise, returned: {} },
              },
            })
            .then(({ result }) => result.note!)
        const refs = orders.flatMap((orderId) => [
          { orderId, ref: `ref_${randomUUID()}` },
          { orderId, ref: `ref_${randomUUID()}` },
        ])
        const results = await Promise.all(
          refs.flatMap(({ orderId, ref }) => [issue(orderId, ref), issue(orderId, ref)])
        )

        const issued = refs.map(({ ref }, index) => {
          const [first, repeat] = [results[2 * index]!, results[2 * index + 1]!]
          expect(repeat.id).toBe(first.id)
          expect(first.refund_ref).toBe(ref)
          return first
        })
        expect(issued.map((row) => row.seq).sort((a, b) => a - b)).toEqual(
          [1, 2, 3, 4, 5, 6, 7, 8].map((step) => notesBefore + step)
        )
        for (const row of issued) {
          expect(row).toMatchObject({
            kind: "credit_note",
            series: "AKCN",
            number: `AKCN/${financialYear(now())}/${String(row.seq).padStart(5, "0")}`,
          })
          expect(row.number.length).toBeLessThanOrEqual(16)
        }
        expect(await highestSeq("AK")).toBe(invoicesBefore)
      })

      it("credits a delivered cash-on-delivery order's return, reason return, on the UPI refund the operator records with its UTR, and emails the UTR", async () => {
        const orderId = await placedCod([{ piece: await piece() }], KOLKATA)
        const { awb } = await createShipment(orderId)
        await scanned(awb, "PICKED UP")
        await sleep(1_100)
        await scanned(awb, "DELIVERED")
        // The courier's cash is captured on delivery (ADR-119).
        await capturedOnDelivery(container, orderId)
        const { return_reason: changedMind } = await operator("/admin/return-reasons", {
          value: `changed_mind_${randomUUID().slice(0, 8)}`,
          label: "Changed mind",
        })
        await receiveReturn(orderId, changedMind.id)
        // A paid order's return waits for its refund.
        await sleep(1_000)
        expect(await documentsOf(orderId, "credit_note")).toEqual([])

        // Runbook item 5: the operator pays ₹1,450 (the piece less the ₹49
        // pickup fee) by UPI, then records the refund with only the UTR.
        await refund(orderId, 1450, "AXIS123456789012")

        await eventually(async () => (await documentsOf(orderId, "credit_note")).length === 1)
        const [note] = await documentsOf(orderId, "credit_note")
        expect(note).toMatchObject({
          reason: "return",
          payment_method: "cod",
          shipping: null,
          totals: expect.objectContaining({ total_paise: 145_000 }),
          lines: [expect.objectContaining({ quantity: 1, line_total_paise: 145_000 })],
        })
        const { email, display_id } = await shopperOf(orderId)
        await eventually(async () => (await emailsTo(email, "refund-initiated")).length === 1)
        const [message] = await emailsTo(email, "refund-initiated")
        expect(message!.subject).toBe(`We've sent your ₹1,450 refund for order AK-${display_id}`)
        expect(message!.text).toContain(
          "Its reference (UTR) is AXIS123456789012, which your bank can look up."
        )
      })

      it("writes the GST register of the period, every line of every document issued in it, whose totals equal the documents' snapshots", async () => {
        const stole = await piece()
        const owner = await buyer()
        const [kolkata, mumbai, cancelled] = [
          await placedCod([{ piece: stole, quantity: 2 }], KOLKATA, owner),
          await placedCod([{ piece: stole }], MUMBAI, owner),
          await placedCod([{ piece: stole }], KOLKATA, owner),
        ]
        for (const orderId of [kolkata, mumbai, cancelled]) {
          await issueInvoiceWorkflow(container).run({ input: { order_id: orderId } })
        }
        // One of the two stoles comes back, refunded less a ₹49 pickup fee.
        const [stoleLine] = (await documentsOf(kolkata, "invoice"))[0]!.lines as unknown as {
          item_id: string
        }[]
        await issueCreditNoteWorkflow(container).run({
          input: {
            order_id: kolkata,
            ref: `ref_${randomUUID()}`,
            reason: "return",
            request: {
              kind: "refund",
              amount_paise: 145_000 as Paise,
              returned: { [stoleLine!.item_id]: 1 },
            },
          },
        })
        await cancelInvoiceWorkflow(container).run({ input: { order_id: cancelled } })
        // A skipped floor row, as runbook item 3.6 writes it after a restore.
        const year = financialYear(now())
        await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(`
          insert into tax_document (id, kind, series, financial_year, seq, number, status, issued_at)
          values ('tax_skipped_AKCN_${year}_900', 'credit_note', 'AKCN', '${year}', 900, 'AKCN/${year}/00900', 'skipped', now())
        `)

        const { written, rows } = await todaysRegister()
        const documents = await invoicing.listTaxDocuments({})
        expect(written.documents).toHaveLength(documents.length)
        expect(new Set(rows.map((row) => row.number))).toEqual(
          new Set(documents.map((document) => document.number))
        )
        const paise = (value: string | undefined) => Math.round(Number(value) * 100)
        for (const document of documents) {
          const own = rows.filter((row) => row.number === document.number)
          expect(own.every((row) => row.status === document.status)).toBe(true)
          if (document.status === "skipped") {
            expect(own).toEqual([expect.objectContaining({ kind: "credit_note", total: "" })])
            continue
          }
          const sum = (column: string) => own.reduce((total, row) => total + paise(row[column]), 0)
          expect([
            document.number,
            sum("taxable_value"),
            sum("cgst"),
            sum("sgst"),
            sum("igst"),
            sum("total"),
          ]).toEqual([
            document.number,
            ...(
              ["taxable_paise", "cgst_paise", "sgst_paise", "igst_paise", "total_paise"] as const
            ).map((key) => (document.totals as Record<string, number>)[key]),
          ])
        }
        const [kolkataInvoice, mumbaiInvoice, cancelledInvoice, note] = [
          (await documentsOf(kolkata, "invoice"))[0]!,
          (await documentsOf(mumbai, "invoice"))[0]!,
          (await documentsOf(cancelled, "invoice"))[0]!,
          (await documentsOf(kolkata, "credit_note"))[0]!,
        ]
        expect(rows.find((row) => row.number === note.number)).toMatchObject({
          kind: "credit_note",
          invoice: kolkataInvoice.number,
          reason: "return",
          quantity: "1",
        })
        expect(rows.find((row) => row.number === mumbaiInvoice.number)).toMatchObject({
          place_of_supply: "27",
          supply_type: "inter_state",
        })
        expect(rows.find((row) => row.number === cancelledInvoice.number)).toMatchObject({
          status: "cancelled",
        })
      })

      // The store's own case (ADR 0144): Medusa counts a piece received damaged in the return's
      // received quantity as well as its damaged one, and the note counts it once.
      it("credits a piece received damaged once: one of two back damaged, refunded, is a note for one piece", async () => {
        const stole = await piece()
        const { order_id: orderId } = await placedPrepaid([{ piece: stole, quantity: 2 }], KOLKATA)
        await createShipment(orderId)
        const { return_reason: damaged } = await operator("/admin/return-reasons", {
          value: `damaged_${randomUUID().slice(0, 8)}`,
          label: "Damaged",
        })
        const order = await orderRow(orderId, ["items.id"])
        const one = [{ id: order!.items![0]!.id, quantity: 1 }]
        const created = await operator("/admin/returns", {
          order_id: orderId,
          location_id: warehouseId,
        })
        const returnId: string = created.return.id
        await operator(`/admin/returns/${returnId}/request-items`, {
          items: one.map((item) => ({ ...item, reason_id: damaged.id })),
        })
        await operator(`/admin/returns/${returnId}/request`)
        await operator(`/admin/returns/${returnId}/receive`)
        await operator(`/admin/returns/${returnId}/dismiss-items`, { items: one })
        await operator(`/admin/returns/${returnId}/receive/confirm`)

        await refund(orderId, 1499)
        await eventually(async () => (await documentsOf(orderId, "credit_note")).length === 1)
        const [note] = await documentsOf(orderId, "credit_note")
        expect(note).toMatchObject({
          reason: "return",
          shipping: null,
          lines: [expect.objectContaining({ quantity: 1, line_total_paise: 149_900 })],
        })
      })

      // The store's own case (ADR 0144): a correction that fails is the error log line with the
      // order, the correction and the error's own words, and nothing is written for it.
      it("logs a correction that fails as tax_correction_failed with the order, the correction and why, and issues nothing for it", async () => {
        const { order_id: orderId } = await placedPrepaid([{ piece: await piece() }], KOLKATA)
        await issueInvoiceWorkflow(container).run({ input: { order_id: orderId } })
        // ₹1,000 of the ₹1,598 invoiced already taken back by a note of no refund of Medusa's.
        await issueCreditNoteWorkflow(container).run({
          input: {
            order_id: orderId,
            ref: `ref_${randomUUID()}`,
            reason: "refund",
            request: { kind: "refund", amount_paise: 100_000 as Paise, returned: {} },
          },
        })

        await refund(orderId, 1000)
        await eventually(async () => correctionFailures(orderId).length === 1)
        const line = `tax_correction_failed order_id=${orderId} correction=credit_note cause=The credit note would take back ₹402 more than its invoice has left`
        expect(correctionFailures(orderId)).toEqual([line])
        expect(await sentry.reported(orderId, "order_id")).toEqual([])
        await lastTryOfRefund(orderId, 2)
        expect(correctionFailures(orderId)).toEqual([line, line])
        expect(await sentry.reported(orderId, "order_id")).toEqual([
          {
            label: "tax_correction_failed",
            value: "The credit note would take back ₹402 more than its invoice has left",
          },
        ])
        const [refundId] = (await paymentOf(orderId)).refunds
        expect(
          (await documentsOf(orderId, "credit_note")).map((note) => note.refund_ref)
        ).not.toContain(refundId)
        await expect(
          correctTaxDocuments(container, orderId, { event: "refunded" })
        ).rejects.toMatchObject({
          message: "The credit note would take back ₹402 more than its invoice has left",
        })
        // Run with no event behind it, as the script runs it, it reports at once.
        expect(correctionFailures(orderId)).toHaveLength(3)
        expect(await sentry.reported(orderId, "order_id")).toHaveLength(2)
      })

      // The store's own case (ADR 0144): an invoice a credit note already corrects is never
      // cancelled, so the register never carries a note against a supply nobody reported.
      it("keeps the invoice a refund's note corrects issued when its order is cancelled in the invoice's month, and the two notes add up to the invoice", async () => {
        const { order_id: orderId } = await placedPrepaid([{ piece: await piece() }], KOLKATA)
        const { fulfillment_id } = await createShipment(orderId)
        const [invoice] = await documentsOf(orderId, "invoice")
        await refund(orderId, 500)
        await eventually(async () => (await documentsOf(orderId, "credit_note")).length === 1)

        await operator(`/admin/orders/${orderId}/fulfillments/${fulfillment_id}/cancel`)
        await operator(`/admin/orders/${orderId}/cancel`)
        await eventually(async () => (await documentsOf(orderId, "credit_note")).length === 2)

        const [refunded, cancellation] = await documentsOf(orderId, "credit_note")
        expect(refunded).toMatchObject({
          reason: "refund",
          totals: expect.objectContaining({ total_paise: 50_000 }),
        })
        expect(cancellation).toMatchObject({ reason: "cancellation", refund_ref: orderId })
        expect((await documentsOf(orderId, "invoice"))[0]).toMatchObject({
          id: invoice!.id,
          status: "issued",
        })
        const totals = (row: Readonly<{ totals: unknown }>) => row.totals as Record<string, number>
        for (const key of [
          "taxable_paise",
          "cgst_paise",
          "sgst_paise",
          "igst_paise",
          "total_paise",
        ]) {
          expect([key, totals(refunded!)[key]! + totals(cancellation!)[key]!]).toEqual([
            key,
            totals(invoice!)[key],
          ])
        }
      })

      // The store's own case (ADR 0144): the cancel handled before the refund's note cancels the
      // invoice, and the refund then takes none. A database error's message holds the row it
      // wrote, the buyer's name and address among them, so its line names the error alone.
      it("cancels the invoice when its cancel is handled before the refund's note, and the refund then issues nothing; a database error is logged by its name and code", async () => {
        const { order_id: orderId } = await placedPrepaid([{ piece: await piece() }], KOLKATA)
        const { fulfillment_id } = await createShipment(orderId)
        const timedOut = Object.assign(
          new Error(
            `insert into "tax_document" ("buyer") values ('{"name":"Asha Sen"}') - canceling statement due to statement timeout`
          ),
          { name: "DriverException", code: "57014" }
        )
        const line = `tax_correction_failed order_id=${orderId} correction=credit_note cause=DriverException 57014`
        const create = jest.spyOn(invoicing, "createTaxDocuments").mockRejectedValue(timedOut)
        try {
          await refund(orderId, 500)
          await eventually(async () => correctionFailures(orderId).length === 1)
          expect(correctionFailures(orderId)).toEqual([line])
          expect(await sentry.reported(orderId, "order_id")).toEqual([])
          await lastTryOfRefund(orderId, 2)
        } finally {
          create.mockRestore()
        }
        expect(correctionFailures(orderId)).toEqual([line, line])
        // The query holds the buyer's name, which reaches neither the log nor Sentry (ADR 0150).
        expect(await sentry.reported(orderId, "order_id")).toEqual([
          {
            label: "tax_correction_failed",
            value: "[query] - canceling statement due to statement timeout",
          },
        ])
        expect(await documentsOf(orderId, "credit_note")).toEqual([])

        await operator(`/admin/orders/${orderId}/fulfillments/${fulfillment_id}/cancel`)
        await operator(`/admin/orders/${orderId}/cancel`)
        await eventually(
          async () => (await documentsOf(orderId, "invoice"))[0]?.status === "cancelled"
        )
        expect(await correctTaxDocuments(container, orderId, { event: "refunded" })).toEqual([])
        expect(await documentsOf(orderId, "credit_note")).toEqual([])
        expect(correctionFailures(orderId)).toHaveLength(2)
      })

      // The store's own case (ADR 0144): the operator's way back, once the event's tries are over, is
      // the tax-corrections script. The bus tries this one again a minute later (ADR 0164), after the
      // script has done its work, and would find the note issued.
      it("issues the credit note a failed correction left missing from the tax-corrections script, and nothing the second time", async () => {
        const { order_id: orderId } = await placedPrepaid([{ piece: await piece() }], KOLKATA)
        // Invoiced forty days back, so the cancellation takes a credit note.
        const restoreClock = overrideClock(() => new Date(Date.now() - 40 * 86_400_000))
        try {
          await issueInvoiceWorkflow(container).run({ input: { order_id: orderId } })
        } finally {
          restoreClock()
        }
        const { fulfillment_id } = await createShipment(orderId)
        const [invoice] = await documentsOf(orderId, "invoice")
        const create = jest
          .spyOn(invoicing, "createTaxDocuments")
          .mockRejectedValueOnce(
            new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The database went away")
          )
        try {
          await operator(`/admin/orders/${orderId}/fulfillments/${fulfillment_id}/cancel`)
          await operator(`/admin/orders/${orderId}/cancel`)
          await eventually(async () => correctionFailures(orderId).length === 1)
        } finally {
          create.mockRestore()
        }
        expect(correctionFailures(orderId)).toEqual([
          `tax_correction_failed order_id=${orderId} correction=credit_note cause=The database went away`,
        ])
        expect(await documentsOf(orderId, "credit_note")).toEqual([])

        const { display_id } = await shopperOf(orderId)
        const done = await runTaxCorrections(container, display_id)
        const [note] = await documentsOf(orderId, "credit_note")
        expect(note).toMatchObject({
          reason: "cancellation",
          refund_ref: orderId,
          totals: invoice!.totals,
        })
        expect(correctedLine(display_id, done)).toBe(
          `tax-corrections #${display_id}: credit note ${note!.number} issued for ${orderId}`
        )
        expect(correctedLine(display_id, await runTaxCorrections(container, display_id))).toBe(
          `tax-corrections #${display_id}: nothing was missing`
        )
        expect(await documentsOf(orderId, "credit_note")).toHaveLength(1)
      })

      // The store's own case (ADR 0144): Order operations lists an order's credit notes oldest
      // first, and the document route serves the latest by its date, or the one its number names.
      it("lists an order's credit notes oldest first, and serves the latest by its date or the one its number names", async () => {
        const orderId = await placedCod([{ piece: await piece() }], KOLKATA)
        await createShipment(orderId)
        const [invoice] = await documentsOf(orderId, "invoice")
        const printable = printableInvoice(invoice!)
        // Two notes across the turn of a financial year, the later one written first: its
        // sequence starts again at 1, so only its date makes it the latest.
        const note = (year: string, seq: number, issuedAt: string, amount: number) => ({
          kind: "credit_note" as const,
          series: "AKCN" as const,
          financial_year: year,
          seq,
          number: `AKCN/${year}/${String(seq).padStart(5, "0")}`,
          order_id: orderId,
          invoice_id: invoice!.id,
          reason: "refund" as const,
          refund_ref: `ref_${randomUUID()}`,
          status: "issued" as const,
          issued_at: new Date(issuedAt),
          ...invoiceParties(printable),
          ...creditNoteSnapshot(printable, [], {
            kind: "refund",
            amount_paise: amount as Paise,
            returned: {},
          })!,
        })
        await invoicing.createTaxDocuments(note("27-28", 1, "2027-04-02T06:00:00.000Z", 20_000))
        await invoicing.createTaxDocuments(note("26-27", 5, "2027-03-30T06:00:00.000Z", 50_000))

        const operations = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
        expect(OrderOperationsResponse.parse(operations.data).credit_notes).toEqual([
          {
            number: "AKCN/26-27/00005",
            issued_at: "2027-03-30T06:00:00.000Z",
            reason: "refund",
            total_paise: 50_000,
          },
          {
            number: "AKCN/27-28/00001",
            issued_at: "2027-04-02T06:00:00.000Z",
            reason: "refund",
            total_paise: 20_000,
          },
        ])
        const latest = await documentText(orderId, "credit_note")
        expect(latest).toContain("Credit note number AKCN/27-28/00001")
        expect(latest).toContain("Total ₹200.00")
        const named = await documentText(orderId, "credit_note", " AKCN/26-27/00005 ")
        expect(named).toContain("Credit note number AKCN/26-27/00005")
        expect(named).toContain("Total ₹500.00")

        const status = async (query: string) =>
          (
            await api.get(`/admin/orders/${orderId}/documents/${query}`, {
              headers: admin,
              validateStatus: () => true,
            })
          ).status
        expect(await status("credit_note?number=AKCN%2F26-27%2F00009")).toBe(404)
        expect(await status("credit_note?number=")).toBe(400)
        // A credit note's number names no invoice.
        expect(await status("invoice?number=AKCN%2F26-27%2F00005")).toBe(404)
      })
    })
  },
})
