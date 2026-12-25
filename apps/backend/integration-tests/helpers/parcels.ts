import { OrderViewResponse, type GstRateClass, type ShipmentBodyInput } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"

import { INVOICING_MODULE } from "../../src/modules/invoicing"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { createPiece, type CatalogFixture, type CreatedPiece, type PieceOptions } from "./catalog"
import { eventsHaveRun } from "./events"
import { shipOrder, type DeliveryPin, type OrderPlacer } from "./orders"
import { courierScan, readCourierOrder } from "./shiprocket"
import { accountHolder } from "./shopper"

// The packing desk of a suite: orders of a piece of their own, Create shipment pressed on them as
// Admin's dialog posts it, and what the shipment rows, Shiprocket, the tax documents and the shopper's
// page then say of the parcel.

/** The booted backend's HTTP client, as the test runner hands it to a suite. */
type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

export type PackingDeskDeps = Readonly<{
  api: Api
  container: MedusaContainer
  /** The headers of the signed-in operator. */
  admin: Record<string, string>
  /** The storefront's publishable key header. */
  storefront: Record<string, string>
  fixture: CatalogFixture
  place: OrderPlacer
}>

/**
 * Several pieces of one order, each as many times as said, with a promotion's code when there is one.
 * One piece at ₹1,499 unless a case says.
 */
type Bag = Readonly<{
  lines?: { piece: CreatedPiece; quantity?: number }[]
  pin?: DeliveryPin
  code?: string
}>

export function packingDesk({
  api,
  container,
  admin,
  storefront,
  fixture,
  place,
}: PackingDeskDeps) {
  const logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
  const invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
  /** The token header of the account that placed each order. */
  const buyers = new Map<string, Record<string, string>>()
  /** The Razorpay order that paid for each order paid online. */
  const razorpayOrders = new Map<string, string>()
  let pieces = 0

  /** A piece of its own, ten in stock, at ₹1,499 unless a case says otherwise. */
  const piece = async (
    more: Readonly<{ price?: number; gst?: GstRateClass; details?: PieceOptions["details"] }> = {}
  ) => {
    pieces += 1
    return createPiece(container, fixture, {
      handle: `desk-piece-${pieces}`,
      title: `Kantha stole ${pieces}`,
      sku: `KANTHA-DSK-${String(pieces).padStart(3, "0")}`,
      price: more.price ?? 1499,
      stocked: 10,
      ...(more.gst && { details: { gst_rate_class: more.gst } }),
      ...(more.details !== undefined && { details: more.details }),
    })
  }

  const bagOf = async ({ lines, pin = "700029" }: Bag) => {
    const buyer = await accountHolder(api, storefront)
    return { lines: lines ?? [{ piece: await piece() }], pin, buyer }
  }
  const shipmentsOf = (orderId: string) =>
    logistics.listShipments({ order_id: orderId }, { order: { created_at: "ASC" } })

  const documents = (orderId: string) =>
    invoicing.listTaxDocuments({ order_id: orderId }, { order: { issued_at: "ASC", seq: "ASC" } })

  /** Create shipment or Resume shipment, whatever it answers, and the message of a refusal. */
  const ship = async (orderId: string, more: Partial<ShipmentBodyInput> = {}) => {
    const body = { cod_confirmed: true, ...more }
    const { status, data } = await shipOrder(api, admin, orderId, body)
    await eventsHaveRun()
    return { status, message: data?.message as string | undefined }
  }

  return {
    piece,

    /** An order in cash by an account of its own: ₹1,598 for the one piece. */
    async placedCod(bag: Bag = {}): Promise<string> {
      const { lines, pin, buyer } = await bagOf(bag)
      const orderId = await place.placedCod(lines, pin, buyer, bag.code)
      buyers.set(orderId, buyer)
      return orderId
    },

    /** An order paid online by an account of its own. */
    async placedPrepaid(bag: Bag = {}): Promise<string> {
      const { lines, pin, buyer } = await bagOf(bag)
      const paid = await place.placedPrepaid(lines, pin, buyer, bag.code)
      const { order_id, razorpay_order_id } = paid
      buyers.set(order_id, buyer)
      razorpayOrders.set(order_id, razorpay_order_id)
      return order_id
    },
    razorpayOrderOf: (orderId: string) => razorpayOrders.get(orderId)!,

    ship,
    shipmentsOf,

    /** A press that must book the parcel: its AWB, its reference and its fulfilment. */
    async shipped(orderId: string) {
      const { status, message } = await ship(orderId)
      if (status !== 200) throw new Error(`Create shipment answered ${status}: ${message}`)
      const [row] = (await shipmentsOf(orderId)).slice(-1)
      return { awb: row!.awb!, reference: row!.sr_order_ref, fulfilment: row!.fulfillment_id! }
    },

    /** Each parcel of the order as Shiprocket holds it, the oldest first: `AK-1001 COD 1598 NEW`. */
    async parcelsOf(orderId: string): Promise<string[]> {
      const sent = (await shipmentsOf(orderId)).filter((row) => row.sr_order_id)
      return Promise.all(
        sent.map(async ({ sr_order_id }) => {
          const order = await readCourierOrder(sr_order_id!)
          const worth = Number(order.sub_total) + Number(order.shipping_charges)
          return [order.order_id, order.payment_method, worth, order.status].join(" ")
        })
      )
    },

    /** The order's tax documents, the oldest first: `invoice issued 1598 cod`. */
    async documentsOf(orderId: string): Promise<string[]> {
      return (await documents(orderId)).map((row) =>
        [
          ...[row.kind, row.status, (row.totals?.total_paise ?? 0) / 100],
          row.reason ?? row.payment_method,
        ].join(" ")
      )
    },

    /** The order's invoices, the oldest first. */
    async invoicesOf(orderId: string) {
      return (await documents(orderId)).filter(({ kind }) => kind === "invoice")
    },

    /** The shopper's own page of the order. */
    async pageOf(orderId: string) {
      const headers = { ...storefront, ...buyers.get(orderId) }
      const { data } = await api.get(`/store/customers/me/orders/${orderId}`, { headers })
      return OrderViewResponse.parse(data)
    },

    /** The courier scans the parcel, and Shiprocket's webhook for the scan reaches the store. */
    async scanned(awb: string, status: string): Promise<void> {
      const headers = { "x-api-key": String(process.env.SHIPROCKET_WEBHOOK_TOKEN) }
      await api.post("/webhooks/courier-events", await courierScan(awb, status), { headers })
      await eventsHaveRun()
    },
  }
}

export type PackingDesk = ReturnType<typeof packingDesk>
