import { OrderOperationsResponse, OrderViewResponse, istDate } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { config } from "../../src/config/env"
import { now } from "../../src/lib/clock"
import { captureDeliveredCash } from "../../src/lib/cod-capture"
import { orderEmailToken, verifyOrderToken } from "../../src/lib/order-link"
import { notifyOrderShipped } from "../../src/lib/order-notifications"
import { RATE_LIMITS } from "../../src/lib/rate-limit"
import { COD_PROVIDER_ID } from "../../src/modules/cod"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { runSetupStore } from "../../src/scripts/setup-store"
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
  recordedCaptures,
  shipOrder,
  type OrderPlacer,
} from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { eventually, orderLinkTokenIn, sentWith } from "../helpers/ses"
import { courierScan, standInShiprocket, type CourierEventSent } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(600_000)

// Courier events (04 T8.3, D.3, D.4, F.3; 03 §5.5): the booted backend
// takes Shiprocket's tracking webhook at /webhooks/courier-events for
// orders placed through the store's own routes and shipped through the
// Order operations widget's route against the Shiprocket fake. The fake
// records each scan, which its tracking read then answers, and composes the
// webhook body Shiprocket sends for it, which the suite posts with the
// token as Shiprocket would. Picked up and Shipped move the order to
// shipped once, with the shipped email; Delivered moves it to delivered
// once the tracking read confirms it, and the cash-on-delivery payment is
// captured; a repeated label is ignored; an unknown label is stored and
// shown; RTO delivered and Cancelled set the shipment's stage; and an event
// that fails is reported to Sentry with its AWB and label and still
// answered 200. The guest order view follows the same parcel through the
// emailed link's token (T8.5, ADR-176): packed with the invoice and the AWB
// after Create shipment, on its way after the scan with the courier's last
// status, delivered on the operator's own Mark as delivered; and the
// invoice's PDF is served behind the token alone.
//
// In this store (ADR 0143): each order is placed by an account of its own, as each of the old
// store's orders had an email of its own, and its buyer follows the parcel on the account's order
// page. The order link's cases open the order's view and its invoice through the emailed link's
// token, minted here as the emails mint it (ADR 0145). A failed event is read from the container's
// logger and from Sentry (ADR 0150), and the shipped email from the fake SES, sent to the account's email (ADR 0139), with the order's link in it.

const KOLKATA = "700029"
if (config.phase !== "run") throw new Error("the HTTP tests run with the run phase's settings")
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Every request to Razorpay goes to this stand-in, for the prepaid order. An order asks
// Shiprocket's stand-in about its delivery PIN code, and a shipment's calls and the courier's scans
// go on to the fake Shiprocket.
const razorpay = standInRazorpay()
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "courier",
  testSuite: ({ api, getContainer }) => {
    describe("courier events", () => {
      let container: MedusaContainer
      let logistics: LogisticsModuleService
      let admin: Record<string, string>
      let fixture: CatalogFixture
      let placer: OrderPlacer
      let storefront: Record<string, string>
      let errors: jest.SpyInstance
      let sentry: ReturnType<typeof recordSentry>
      let pieces = 0
      /** The token header of the account that placed each order. */
      const buyers = new Map<string, Record<string, string>>()

      const token = () => {
        const value = process.env.SHIPROCKET_WEBHOOK_TOKEN
        if (!value) throw new Error("setup.js sets SHIPROCKET_WEBHOOK_TOKEN before any suite")
        return value
      }

      const operations = async (orderId: string) => {
        const response = await api.get(`/admin/orders/${orderId}/shipments`, { headers: admin })
        expect(response.status).toBe(200)
        return OrderOperationsResponse.parse(response.data)
      }

      /** An order of the piece, placed by an account of its own: its id. */
      const ownOrder = async (piece: CreatedPiece, method: "cod" | "prepaid" = "cod") => {
        const buyer = await accountHolder(api, storefront)
        const orderId =
          method === "cod"
            ? await placer.placedCod([{ piece }], KOLKATA, buyer)
            : (await placer.placedPrepaid([{ piece }], KOLKATA, buyer)).order_id
        buyers.set(orderId, buyer)
        return orderId
      }

      /** An order placed and shipped through the widget's route: its id and the AWB its parcel carries. */
      const shippedOrder = async (method: "cod" | "prepaid" = "cod") => {
        pieces += 1
        const piece = await createPiece(container, fixture, {
          handle: `courier-piece-${pieces}`,
          title: `Dokra horse ${pieces}`,
          sku: `DOKRA-HRS-${String(pieces).padStart(3, "0")}`,
          price: 1499,
          stocked: 5,
        })
        const orderId = await ownOrder(piece, method)
        const response = await shipOrder(api, admin, orderId, { cod_confirmed: true })
        if (response.status !== 200) {
          throw new Error(`Create shipment answered ${response.status}: ${response.data?.message}`)
        }
        const [row] = await logistics.listShipments({ order_id: orderId })
        return { orderId, awb: row!.awb!, fulfillmentId: row!.fulfillment_id! }
      }

      /** The order view as the order's page in the account opens it, with its buyer's token. */
      const accountView = async (orderId: string) => {
        const response = await api.get(`/store/customers/me/orders/${orderId}`, {
          headers: { ...storefront, ...buyers.get(orderId) },
          validateStatus: () => true,
        })
        expect(response.status).toBe(200)
        return OrderViewResponse.parse(response.data)
      }

      /** The order view as the emailed link opens it: the 7-day token the order emails carry. */
      const emailedView = async (orderId: string) => {
        const response = await api.get(`/store/order-links/${orderEmailToken(orderId, now())}`, {
          headers: storefront,
          validateStatus: () => true,
        })
        expect(response.status).toBe(200)
        return OrderViewResponse.parse(response.data)
      }

      /** The invoice's PDF behind a token, as the order page downloads it: the status and, when served, the headers and the text of its first page. */
      const invoiceBehind = async (token: string) => {
        const response = await api.get(`/store/order-links/${token}/invoice`, {
          headers: storefront,
          responseType: "arraybuffer",
          validateStatus: () => true,
        })
        if (response.status !== 200) return { status: response.status }
        // unpdf ships ES modules only, which the CommonJS tests load with import().
        const { extractText } = await import("unpdf")
        const { text } = await extractText(new Uint8Array(response.data), { mergePages: false })
        return {
          status: 200,
          type: String(response.headers["content-type"]),
          disposition: String(response.headers["content-disposition"]),
          page: String(text[0]).replace(/\s+/g, " "),
        }
      }

      /** The order's cash-on-delivery payments, and whether each is captured. */
      const codPayments = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: [
            "payment_collections.payments.provider_id",
            "payment_collections.payments.captured_at",
          ],
          filters: { id: orderId },
        })
        // Typed by hand: the check runs without Medusa's generated types too.
        const order = data[0] as unknown as
          | {
              payment_collections?:
                | ({
                    payments?: ({ provider_id?: string; captured_at?: unknown } | null)[] | null
                  } | null)[]
                | null
            }
          | undefined
        return (order?.payment_collections ?? [])
          .flatMap((collection) => collection?.payments ?? [])
          .flatMap((payment) =>
            payment?.provider_id === COD_PROVIDER_ID
              ? [{ captured: Boolean(payment.captured_at) }]
              : []
          )
      }

      /** The email of the account that placed the order, where its emails go. */
      const emailOf = async (orderId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["customer.email"],
          filters: { id: orderId },
        })
        return String(data[0]?.customer?.email)
      }

      /** The shipped emails the fake SES took for an address. */
      const shippedEmails = (address: string) => sentWith(address, "order-shipped")

      /** The route's log lines for the courier events that failed for an AWB, or for none. */
      const failures = (awb: string | null) =>
        errors.mock.calls
          .map(([line]) => String(line))
          .filter((line) => line.startsWith(`courier_event_failed awb=${awb ?? "none"} `))

      /** Posts a webhook body as Shiprocket does, with the token unless another is given. */
      const deliver = (body: unknown, apiKey: string | null = token()) =>
        api.post("/webhooks/courier-events", body, {
          headers: apiKey === null ? {} : { "x-api-key": apiKey },
          validateStatus: () => true,
        })

      /** The courier scans the parcel, and Shiprocket's webhook for the scan reaches the store. */
      const scanned = async (awb: string, status: string): Promise<CourierEventSent> => {
        const body = await courierScan(awb, status)
        const response = await deliver(body)
        expect(response.status).toBe(200)
        return body
      }

      beforeAll(async () => {
        container = getContainer()
        logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        sentry = recordSentry()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        admin = await signInOperator(container, api)
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        storefront = { "x-publishable-api-key": String(publishableKey) }
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        fixture = await catalogFixture(container)
      })

      afterAll(async () => {
        errors.mockRestore()
        await sentry.close()
      })

      it("moves the order to shipped once on Picked up, keeping the AWB and tracking link; Shipped after it and a repeated label change nothing more", async () => {
        const { orderId, awb } = await shippedOrder()
        const before = await operations(orderId)
        expect(before.fulfilment).toMatchObject({ shipped_at: null, delivered_at: null })
        expect(before.shipment?.last_status).toBeNull()

        await scanned(awb, "PICKED UP")
        const picked = await operations(orderId)
        expect(picked.fulfilment).toEqual({
          awb,
          tracking_url: `https://shiprocket.co/tracking/${awb}`,
          label_url: before.fulfilment!.label_url,
          shipped_at: expect.any(String),
          delivered_at: null,
        })
        expect(picked.shipment?.last_status).toEqual({ label: "PICKED UP", at: expect.any(String) })

        // Shiprocket's timestamps count whole seconds: the next scan is a later one.
        await sleep(1_100)
        await scanned(awb, "SHIPPED")
        const shipped = await operations(orderId)
        expect(shipped.fulfilment?.shipped_at).toBe(picked.fulfilment!.shipped_at)
        expect(shipped.shipment?.last_status?.label).toBe("SHIPPED")

        await sleep(1_100)
        await scanned(awb, "SHIPPED")
        expect((await operations(orderId)).shipment?.last_status).toEqual(
          shipped.shipment?.last_status
        )
        expect(failures(awb)).toEqual([])
        const to = await emailOf(orderId)
        await eventually(async () => (await shippedEmails(to)).length === 1)
        await sleep(1_000)
        expect(await shippedEmails(to)).toHaveLength(1)
      })

      it("moves the order to delivered once the tracking read confirms Delivered, and captures the courier's cash once", async () => {
        const { orderId, awb } = await shippedOrder()
        await scanned(awb, "PICKED UP")
        await sleep(1_100)
        await scanned(awb, "IN TRANSIT")
        expect(await codPayments(orderId)).toEqual([{ captured: false }])

        await sleep(1_100)
        await scanned(awb, "DELIVERED")
        const delivered = await operations(orderId)
        expect(delivered.fulfilment?.delivered_at).toEqual(expect.any(String))
        expect(delivered.shipment?.last_status?.label).toBe("DELIVERED")
        await eventually(async () => (await codPayments(orderId))[0]?.captured === true)

        await sleep(1_100)
        await scanned(awb, "DELIVERED")
        expect((await operations(orderId)).fulfilment).toEqual(delivered.fulfilment)
        expect(await codPayments(orderId)).toEqual([{ captured: true }])
        expect(failures(awb)).toEqual([])
      })

      // The store's own cases (ADR 0164). Medusa's capture workflow captures the payment first and
      // writes the order's transaction after, so a try that stops between the two leaves an order
      // that reads unpaid while its payment reads captured.

      /** A delivered cash order whose first try stopped between the two: its id and its fulfilment's. */
      const halfCaptured = async () => {
        const { orderId, awb, fulfillmentId } = await shippedOrder()
        await scanned(awb, "PICKED UP")
        await sleep(1_100)
        const write = jest
          .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
          .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
        const failed = `cod_capture_failed order_id=${orderId} fulfillment_id=${fulfillmentId} cause=Error`
        try {
          await scanned(awb, "DELIVERED")
          await eventually(async () => errors.mock.calls.some(([line]) => line === failed))
        } finally {
          write.mockRestore()
        }
        expect(await codPayments(orderId)).toEqual([{ captured: true }])
        expect(await recordedCaptures(container, orderId)).toEqual([])
        return { orderId, fulfillmentId }
      }

      it("records the cash on the event's next try when the first stopped after the payment's capture, and tells Sentry nothing", async () => {
        const { orderId, fulfillmentId } = await halfCaptured()

        await tryAgainNow(container, "delivery.created", { id: fulfillmentId })

        await capturedOnDelivery(container, orderId)
        expect(await recordedCaptures(container, orderId)).toEqual([1598])
        expect(await sentry.reported(orderId, "order_id")).toEqual([])
      })

      it("records the cash once when two runs meet at a capture left half made", async () => {
        const { orderId, fulfillmentId } = await halfCaptured()

        await Promise.all([
          captureDeliveredCash(container, fulfillmentId),
          captureDeliveredCash(container, fulfillmentId),
        ])

        expect(await recordedCaptures(container, orderId)).toEqual([1598])
      })

      it("does not deliver on a Delivered the tracking read does not confirm: the event is logged and reported to Sentry with its AWB and label, and still answered 200", async () => {
        const { orderId, awb } = await shippedOrder()
        const picked = await scanned(awb, "PICKED UP")

        // The webhook carries no signature: a Delivered the courier never scanned.
        const forged = await deliver({
          ...picked,
          current_status: "DELIVERED",
          shipment_status: "DELIVERED",
        })
        expect(forged.status).toBe(200)
        const after = await operations(orderId)
        expect(after.fulfilment?.delivered_at).toBeNull()
        expect(after.shipment?.last_status?.label).toBe("PICKED UP")
        expect(await codPayments(orderId)).toEqual([{ captured: false }])
        expect(failures(awb)).toEqual([
          `courier_event_failed awb=${awb} courier_status=DELIVERED cause=Shiprocket's tracking does not confirm DELIVERED for AWB ${awb}: it reads Picked Up`,
        ])
        expect(await sentry.reported(awb, "awb")).toEqual([
          {
            label: "courier_event_failed",
            courier_status: "DELIVERED",
            value: `Shiprocket's tracking does not confirm DELIVERED for AWB ${awb}: it reads Picked Up`,
          },
        ])

        // The courier's own Delivered, which the tracking read confirms, covers it.
        await sleep(1_100)
        await scanned(awb, "DELIVERED")
        expect((await operations(orderId)).fulfilment?.delivered_at).toEqual(expect.any(String))
        await eventually(async () => (await codPayments(orderId))[0]?.captured === true)
      })

      it("answers 200 and reports an event that has no fulfilment to move, and marks the shipment Shiprocket cancelled", async () => {
        const { orderId, awb } = await shippedOrder()
        const [row] = await logistics.listShipments({ order_id: orderId })
        const cancelled = await api.post(
          `/admin/orders/${orderId}/fulfillments/${row!.fulfillment_id}/cancel`,
          {},
          { headers: admin, validateStatus: () => true }
        )
        expect(cancelled.status).toBe(200)

        // A pickup scanned after the operator cancelled the fulfilment.
        await scanned(awb, "PICKED UP")
        expect(failures(awb)).toEqual([
          `courier_event_failed awb=${awb} courier_status=PICKED UP cause=Shiprocket reports PICKED UP for AWB ${awb}, whose shipment ${row!.sr_order_ref} has no live fulfilment to move`,
        ])
        expect(await sentry.reported(awb, "awb")).toEqual([
          {
            label: "courier_event_failed",
            courier_status: "PICKED UP",
            value: `Shiprocket reports PICKED UP for AWB ${awb}, whose shipment ${row!.sr_order_ref} has no live fulfilment to move`,
          },
        ])
        expect((await logistics.listShipments({ order_id: orderId }))[0]).toMatchObject({
          stage: "label_ready",
          last_status_label: null,
        })

        await sleep(1_100)
        await scanned(awb, "CANCELED")
        expect(await operations(orderId)).toMatchObject({
          shipment: { stage: "cancelled", last_status: { label: "CANCELED" } },
          fulfilment: null,
          action: "create",
        })
      })

      it("leaves a live fulfilment to the operator when Shiprocket reports its shipment cancelled: the label is shown and Create shipment offers nothing", async () => {
        const { orderId, awb } = await shippedOrder()
        await scanned(awb, "CANCELED")
        expect(await operations(orderId)).toMatchObject({
          shipment: { stage: "label_ready", last_status: { label: "CANCELED" } },
          fulfilment: { awb, shipped_at: null },
          action: null,
        })
        expect(failures(awb)).toEqual([])
      })

      it("stores an unknown label as the last status without guessing, and sets the stage rto once tracking confirms RTO delivered", async () => {
        const { orderId, awb } = await shippedOrder("prepaid")
        await scanned(awb, "PICKED UP")
        await sleep(1_100)
        await scanned(awb, "BAGGED AT HUB")
        expect(await operations(orderId)).toMatchObject({
          shipment: { stage: "label_ready", last_status: { label: "BAGGED AT HUB" } },
          fulfilment: { delivered_at: null },
        })

        await sleep(1_100)
        await scanned(awb, "RTO INITIATED")
        await sleep(1_100)
        await scanned(awb, "RTO DELIVERED")
        expect(await operations(orderId)).toMatchObject({
          shipment: { stage: "rto", last_status: { label: "RTO DELIVERED" } },
          action: null,
        })
        // The buyer's view says that it is back, with neither the courier's word nor its page (ADR 0206).
        expect(await accountView(orderId)).toMatchObject({ stage: "returned", parcel: null })
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["fulfillments.shipped_at", "fulfillments.delivered_at"],
          filters: { id: orderId },
        })
        expect(data[0]?.fulfillments).toEqual([
          expect.objectContaining({ shipped_at: expect.any(Date), delivered_at: null }),
        ])
        expect(failures(awb)).toEqual([])
      })

      // The store's own case (ADR 0143): the stop after a return to origin holds at the route, not
      // only in the widget, which offers nothing for it.
      it("refuses Create shipment sent straight to the route once the courier has returned the parcel to origin", async () => {
        const { orderId, awb } = await shippedOrder()
        await scanned(awb, "PICKED UP")
        await sleep(1_100)
        await scanned(awb, "RTO DELIVERED")
        const { display_id, shipment } = await operations(orderId)
        expect(shipment?.stage).toBe("rto")

        const refused = await shipOrder(api, admin, orderId, { cod_confirmed: true })
        expect(refused.status).toBe(400)
        expect(refused.data.message).toBe(
          `Order #${display_id} was returned to origin, and a returned order is not shipped again`
        )
        expect(await logistics.listShipments({ order_id: orderId })).toHaveLength(1)
      })

      it("changes nothing for an AWB the store never booked and tells the operator of it, and refuses a call without the webhook token", async () => {
        const { orderId, awb } = await shippedOrder()
        const picked = await courierScan(awb, "PICKED UP")
        expect((await deliver(picked, null)).status).toBe(401)
        expect((await deliver(picked, "not-the-webhook-token")).status).toBe(401)
        expect((await operations(orderId)).fulfilment?.shipped_at).toBeNull()

        const stranger = "799999999999"
        expect((await deliver({ ...picked, awb: stranger })).status).toBe(200)
        expect(failures(stranger)).toEqual([])
        const { shipment, fulfilment } = await operations(orderId)
        expect([shipment?.awb, shipment?.last_status, fulfilment?.shipped_at]).toEqual([
          awb,
          null,
          null,
        ])
        // It named the order of a parcel that has another AWB (ADR 0207).
        expect(await sentry.reported(stranger, "awb")).toEqual([
          {
            label: "scan_unmatched",
            courier_status: "PICKED UP",
            value: `Shiprocket told of PICKED UP for AWB ${stranger}, as the parcel of ${shipment!.reference}. It says that this parcel has AWB ${awb}, so nothing was changed`,
          },
        ])

        // An event that names no parcel, such as a test of the webhook URL.
        expect((await deliver({})).status).toBe(200)
        expect(failures(null)).toEqual([
          "courier_event_failed awb=none courier_status=none cause=The courier event names no AWB",
        ])
        expect(await sentry.reported("none", "awb")).toEqual([
          {
            label: "courier_event_failed",
            courier_status: "none",
            value: "The courier event names no AWB",
          },
        ])
      })

      it("follows the parcel in the account's order view: packed with the invoice and the AWB, on its way with the courier's last status, and delivered on the operator's own Mark as delivered", async () => {
        const { orderId, awb, fulfillmentId } = await shippedOrder()
        const today = istDate(now())

        const packed = await accountView(orderId)
        expect(packed.stage).toBe("packed")
        expect(packed.steps.map(({ step, state, done_on }) => [step, state, done_on])).toEqual([
          ["placed", "done", today],
          ["confirmed", "done", today],
          ["packed", "done", today],
          ["shipped", "current", null],
          ["delivered", "upcoming", null],
        ])
        expect(packed.parcel).toEqual({
          awb,
          tracking_url: `https://shiprocket.co/tracking/${awb}`,
          last_status: null,
        })
        expect(packed.invoice).toEqual({
          number: expect.stringMatching(/^AK\/\d{2}-\d{2}\/\d{6}$/),
          issued_at: expect.any(String),
          status: "issued",
        })

        await scanned(awb, "PICKED UP")
        const shipped = await accountView(orderId)
        expect(shipped.stage).toBe("shipped")
        expect(shipped.steps[3]).toEqual({
          step: "shipped",
          state: "done",
          done_on: today,
          expected: null,
        })
        expect(shipped.steps[4]).toMatchObject({ step: "delivered", state: "current" })
        expect(shipped.parcel?.last_status).toEqual({ label: "PICKED UP", at: expect.any(String) })

        // The operator's native Mark as delivered (04 D.8), the manual
        // fallback when the Shiprocket panel shows a delivery the store missed.
        const marked = await api.post(
          `/admin/orders/${orderId}/fulfillments/${fulfillmentId}/mark-as-delivered`,
          {},
          { headers: admin, validateStatus: () => true }
        )
        expect(marked.status).toBe(200)
        const delivered = await accountView(orderId)
        expect(delivered.stage).toBe("delivered")
        expect(delivered.steps.map(({ step, state, done_on }) => [step, state, done_on])).toEqual([
          ["placed", "done", today],
          ["confirmed", "done", today],
          ["packed", "done", today],
          ["shipped", "done", today],
          ["delivered", "done", today],
        ])
        expect(delivered.parcel?.last_status?.label).toBe("PICKED UP")
        // The courier's cash is captured after Mark as delivered answers: wait for it, so the
        // capture never meets the next case's database.
        await capturedOnDelivery(container, orderId)
      })

      it("names one order to its token and nothing else: order A's token never opens order B, its invoice or a token re-aimed at B", async () => {
        const [a, b] = await Promise.all([shippedOrder(), shippedOrder()])
        const viewA = await emailedView(a.orderId)
        const viewB = await emailedView(b.orderId)
        expect(viewA.display_id).not.toBe(viewB.display_id)
        expect(viewA.parcel?.awb).toBe(a.awb)
        expect(viewB.parcel?.awb).toBe(b.awb)
        expect(viewA.invoice?.number).not.toBe(viewB.invoice?.number)
        const tokenA = orderEmailToken(a.orderId, now())
        const served = await invoiceBehind(tokenA)
        expect(served.page).toContain(viewA.invoice!.number)
        expect(served.page).not.toContain(viewB.invoice!.number)

        // A's payload re-aimed at B under A's signature: not A's token any more, so nothing.
        const [body, signature] = tokenA.split(".") as [string, string]
        const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { o: string }
        const reaimed = `${Buffer.from(JSON.stringify({ ...payload, o: b.orderId })).toString("base64url")}.${signature}`
        const response = await api.get(`/store/order-links/${reaimed}`, {
          headers: storefront,
          validateStatus: () => true,
        })
        expect(response.status).toBe(404)
        expect((await invoiceBehind(reaimed)).status).toBe(404)
      })

      it("serves the invoice's PDF behind the order's token alone: not before the invoice is issued, and never to a forged or expired token", async () => {
        const piece = await createPiece(container, fixture, {
          handle: "courier-invoice-piece",
          title: "Dokra lamp",
          sku: "DOKRA-LMP-001",
          price: 1899,
          stocked: 3,
        })
        const orderId = await ownOrder(piece)
        const token = orderEmailToken(orderId, now())
        expect((await invoiceBehind(token)).status).toBe(404)
        expect((await emailedView(orderId)).invoice).toBeNull()

        const response = await shipOrder(api, admin, orderId, { cod_confirmed: true })
        expect(response.status).toBe(200)
        const { invoice } = await emailedView(orderId)
        const served = await invoiceBehind(token)
        expect(served).toMatchObject({
          status: 200,
          type: "application/pdf",
          disposition: `attachment; filename="${invoice!.number.replaceAll("/", "-")}.pdf"`,
        })
        expect(served.page).toContain(invoice!.number)
        expect(served.page).toContain("Dokra lamp")

        const [body] = token.split(".")
        expect((await invoiceBehind(`${body}.forgedsignature`)).status).toBe(404)
        const expired = orderEmailToken(orderId, new Date(now().getTime() - 8 * 24 * 3_600_000))
        expect((await invoiceBehind(expired)).status).toBe(404)
      })

      // The store's own case (ADR 0145): each download draws the PDF again, so an order's are
      // counted, whichever of its emails' tokens asks, as the account's are (ADR 0140).
      it("refuses an order's 21st invoice download in ten minutes through its links with 429 and the seconds to wait, and leaves another order's alone", async () => {
        const [a, b] = await Promise.all([shippedOrder(), shippedOrder()])
        const tokens = [
          orderEmailToken(a.orderId, now()),
          orderEmailToken(a.orderId, new Date(now().getTime() - 3_600_000)),
        ]
        const download = (token: string) =>
          api.get(`/store/order-links/${token}/invoice`, {
            headers: storefront,
            responseType: "arraybuffer",
            validateStatus: () => true,
          })
        const { limit } = RATE_LIMITS["invoice_download:order"]

        for (let time = 0; time < limit; time += 1) {
          expect((await download(tokens[time % 2]!)).status).toBe(200)
        }
        const refused = await download(tokens[0]!)

        expect(refused.status).toBe(429)
        expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0)
        expect((await download(orderEmailToken(b.orderId, now()))).status).toBe(200)
      })

      it("sends one order-shipped email per fulfilment, with the tracking link, however often it is replayed, and none for an order with notifications off", async () => {
        const { orderId, awb } = await shippedOrder()
        const to = await emailOf(orderId)
        await scanned(awb, "PICKED UP")
        await eventually(async () => (await shippedEmails(to)).length === 1)
        const [message] = await shippedEmails(to)
        const { display_id } = await operations(orderId)
        expect(message!.subject).toBe(`Your order AK-${display_id} is on its way`)
        const text = message!.text
        expect(text).toContain(`The tracking number is ${awb}.`)
        expect(text).toContain(`Track your parcel https://shiprocket.co/tracking/${awb}`)
        expect(verifyOrderToken(orderLinkTokenIn(text), now())).toEqual({
          order_id: orderId,
          scope: "view",
        })

        const [row] = await logistics.listShipments({ order_id: orderId })
        await notifyOrderShipped(container, row!.fulfillment_id!)
        await notifyOrderShipped(container, row!.fulfillment_id!)
        await sleep(1_000)
        expect(await shippedEmails(to)).toHaveLength(1)

        const quiet = await shippedOrder()
        await container
          .resolve(Modules.ORDER)
          .updateOrders(quiet.orderId, { no_notification: true })
        await scanned(quiet.awb, "PICKED UP")
        expect((await operations(quiet.orderId)).fulfilment?.shipped_at).toEqual(expect.any(String))
        await sleep(2_000)
        expect(await shippedEmails(await emailOf(quiet.orderId))).toHaveLength(0)
      })
    })
  },
})
