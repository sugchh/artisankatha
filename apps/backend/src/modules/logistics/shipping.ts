import { createHash } from "node:crypto"

import {
  BUSINESS,
  findIndianState,
  formatINR,
  formatISTClock,
  indianMobileDigits,
  istDate,
  orderNumber,
  percentFromRateBp,
  toPaise,
  toRupees,
  type AddressLike,
  type AppEnv,
  type Business,
  type OrderOperationsDTO,
  type Paise,
  type PaymentProvider,
  type ShipmentBodyOutput,
  type ShipmentStage,
} from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import { printableInvoice, type PrintableInvoice, type TaxDocumentRow } from "../invoicing/document"
import type { InvoiceLine, TaxedLine } from "../invoicing/snapshot"
import type { CourierOrder, FoundOrder, OrderUnderReference } from "../shiprocket/client"
import type { BookedShipment } from "../shiprocket/service"

// The rules of a shipment that need no database and no courier (ADR 0141): where a press may book,
// the parcel the Create shipment dialog starts from, the reference Shiprocket is sent, which row a
// press of Create shipment works on, the order's current parcel as Admin and the order's page read
// it, the value the e-way bill stop reads, and the adhoc order built from the issued invoice, so
// the courier is told exactly what the invoice says.

/**
 * Why a press of Create shipment may not book here, or null when it may. Outside production a
 * press books only with the Shiprocket that SHIPROCKET_API_BASE_URL names, the fake on a
 * developer's machine, so a stray press on a development store never books a real, paid courier on
 * the store's real account.
 */
export function courierBookingRefusal(
  appEnv: AppEnv,
  apiBaseUrl: string | undefined
): string | null {
  return appEnv === "production" || apiBaseUrl
    ? null
    : "This store books parcels with the real Shiprocket only in production. To try Create shipment here, point SHIPROCKET_API_BASE_URL at the fake Shiprocket."
}

/** A variant's measures as Medusa keeps them: grams and centimetres. */
export type VariantMeasures = Readonly<{
  weight: number | null
  length: number | null
  width: number | null
  height: number | null
}>

export type ParcelLine = Readonly<{ quantity: number; variant: VariantMeasures | null }>

/** The parcel in whole grams and centimetres. A measure no piece states is empty. */
type ParcelPreset = OrderOperationsDTO["parcel"]

/**
 * The packed parcel summed from the order's variants: the pieces stacked, so the weights and
 * heights add up and the parcel is as long and as wide as the largest piece, each rounded up to a
 * whole gram or centimetre. A measure any piece leaves out is empty, for the operator to enter. The
 * dialog's values are what Shiprocket is sent.
 */
export function parcelPreset(lines: readonly ParcelLine[]): ParcelPreset {
  const each = (measure: keyof VariantMeasures) =>
    lines.map((line) => {
      const value = line.variant?.[measure]
      return typeof value === "number" && value > 0 ? { value, quantity: line.quantity } : null
    })
  const sum = (measure: keyof VariantMeasures) => {
    const values = each(measure)
    return values.every((entry) => entry !== null)
      ? Math.ceil(values.reduce((total, entry) => total + entry.value * entry.quantity, 0))
      : null
  }
  const largest = (measure: keyof VariantMeasures) => {
    const values = each(measure)
    return values.every((entry) => entry !== null)
      ? Math.ceil(Math.max(...values.map((entry) => entry.value)))
      : null
  }
  const known = lines.length > 0
  return {
    weight_g: known ? sum("weight") : null,
    length_cm: known ? largest("length") : null,
    width_cm: known ? largest("width") : null,
    height_cm: known ? sum("height") : null,
  }
}

/**
 * The order id Shiprocket is sent: the order's number, AK-1042, then with -2, -3 for each shipment
 * created again, because Shiprocket makes one order for an id, ever.
 */
export function shipmentReference(displayId: number, earlierShipments: number): string {
  const reference = orderNumber(displayId)
  return earlierShipments === 0 ? reference : `${reference}-${earlierShipments + 1}`
}

/**
 * The lock that one order's Create shipment and Cancel order run under, one at a time: how long one
 * waits for the other, in seconds. Of the store's locks on an order it is the first that anything takes
 * (lib/locks.ts).
 */
export function orderShipmentLock(orderId: string) {
  return { key: `shipment:${orderId}`, timeout: 60 } as const
}

/** The fields of an order's shipments that its parcel is read from, the order view's and Admin's. */
export const PARCEL_SHIPMENT_FIELDS = [
  "id",
  "order_id",
  "fulfillment_id",
  "sr_order_ref",
  "awb",
  "ewaybill_no",
  "stage",
  "last_status_label",
  "last_status_at",
  "last_error",
  "created_at",
] as const

/** A shipment as Query reads PARCEL_SHIPMENT_FIELDS. */
export type ParcelShipmentRow = Readonly<{
  id: string
  order_id: string
  fulfillment_id: string | null
  sr_order_ref: string
  awb: string | null
  ewaybill_no: string | null
  stage: ShipmentStage
  last_status_label: string | null
  last_status_at: string | Date | null
  last_error: string | null
  created_at: string | Date
}>

/** What a row needs for `currentShipment` to choose it. */
type ShipmentLike = Pick<ParcelShipmentRow, "stage" | "fulfillment_id" | "awb" | "created_at">

/** A fulfilment as a shipment reads it: whether it stands, and the AWB the Shiprocket provider kept in its data. */
export type FulfilmentFacts = Readonly<{
  id: string
  canceled_at: string | Date | null
  awb: string | null
}>

/** The facts of a fulfilment as Query reads it, with its `data`. */
export function fulfilmentFacts(
  fulfilment: Readonly<{ id: string; canceled_at?: string | Date | null; data?: unknown }>
): FulfilmentFacts {
  const awb = (fulfilment.data as Record<string, unknown> | null | undefined)?.["awb"]
  return {
    id: fulfilment.id,
    canceled_at: fulfilment.canceled_at ?? null,
    awb: typeof awb === "string" && awb !== "" ? awb : null,
  }
}

/**
 * A shipment row's fulfilments: the one it recorded, and any that holds its AWB, since a run that
 * failed between creating the fulfilment and recording it left the row without its id.
 */
export function fulfilmentsOf<Fulfilment extends FulfilmentFacts>(
  row: Pick<ShipmentLike, "fulfillment_id" | "awb">,
  fulfilments: readonly Fulfilment[]
): Fulfilment[] {
  return fulfilments.filter(
    (fulfilment) =>
      fulfilment.id === row.fulfillment_id || (row.awb !== null && fulfilment.awb === row.awb)
  )
}

/**
 * Whether the order has a standing fulfilment that no shipment row owns: one made in Admin on
 * Medusa's manual provider before the store booked parcels through Shiprocket (ADR 0141). Its
 * pieces have left, so Create shipment has nothing to book.
 */
export function fulfilledOutside(
  rows: readonly Pick<ShipmentLike, "fulfillment_id" | "awb">[],
  fulfilments: readonly FulfilmentFacts[]
): boolean {
  return fulfilments.some(
    (fulfilment) =>
      !fulfilment.canceled_at && rows.every((row) => fulfilmentsOf(row, [fulfilment]).length === 0)
  )
}

/** The fields of an order's fulfilments a parcel is read from: their dates, the provider's data with the AWB, and the one label. */
export const PARCEL_FULFILMENT_FIELDS = [
  "fulfillments.id",
  "fulfillments.created_at",
  "fulfillments.canceled_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.data",
  "fulfillments.labels.tracking_number",
  "fulfillments.labels.tracking_url",
  "fulfillments.labels.label_url",
] as const

/** A fulfilment as Query reads PARCEL_FULFILMENT_FIELDS: its dates, its data and its label. */
export type FulfilmentRow = Readonly<{
  id: string
  created_at: string | Date
  canceled_at?: string | Date | null
  shipped_at?: string | Date | null
  delivered_at?: string | Date | null
  data?: unknown
  labels?:
    | readonly ({
        tracking_number?: string | null
        tracking_url?: string | null
        label_url?: string | null
      } | null)[]
    | null
}>

type CurrentParcel<Row, Fulfilment> = Readonly<{
  current: CurrentShipment<Row>
  /** The row a press works on, or the courier's outcome: what the shipment's stage is read from. */
  shipment: Row | null
  /** The working row's standing fulfilment, once Medusa has it: Admin shows its label and dates in place of the stage. */
  fulfilment: Fulfilment | null
  /** The standing fulfilment of the row the order is on, the courier's outcome included: the parcel as its buyer follows it, returned to origin or not. */
  parcelFulfilment: Fulfilment | null
}>

/**
 * The order's current parcel, as the Order operations widget and the order's page both read it:
 * the shipment row and the standing fulfilment that `currentShipment` finds, and the parcel's own
 * fulfilment, which a returned parcel keeps though the widget shows the return in its place.
 */
export function currentParcel<Row extends ShipmentLike, Fulfilment extends FulfilmentRow>(
  rows: readonly Row[],
  fulfilments: readonly Fulfilment[]
): CurrentParcel<Row, Fulfilment> {
  const facts = fulfilments.map(fulfilmentFacts)
  const current = currentShipment(rows, facts)
  const shipment = current.row ?? current.outcome
  const byId = (id: string | null | undefined) =>
    fulfilments.find((candidate) => candidate.id === id) ?? null
  const live = shipment ? fulfilmentsOf(shipment, facts).find((own) => !own.canceled_at) : null
  return {
    current,
    shipment,
    fulfilment: byId(current.fulfillment_id),
    parcelFulfilment: byId(live?.id),
  }
}

/** The AWB a fulfilment carries, from its label or the provider's data. */
export function awbOf(fulfilment: FulfilmentRow): string | null {
  return fulfilment.labels?.[0]?.tracking_number ?? fulfilmentFacts(fulfilment).awb
}

export type CurrentShipment<Row> = Readonly<{
  /** The row a press of Create shipment works on, or none, when it creates a new one. */
  row: Row | null
  /** The row's standing fulfilment: nothing is left to do. */
  fulfillment_id: string | null
  /** The standing fulfilment holds the row's AWB, but the row never recorded it. */
  unrecorded: boolean
  /** The newest row, when the courier returned it to origin or cancelled it. */
  outcome: Row | null
}>

/**
 * Which shipment a press of Create shipment works on: the order's newest row, unless the courier
 * returned or cancelled it, or its fulfilment was cancelled. A fulfilment is the row's when the row
 * recorded it or it holds the row's AWB. Cancelling it cancels the Shiprocket order through the
 * provider, whether the operator cancelled it or a failed run's compensation did, so that row is
 * over and the next press creates a new one. A standing fulfilment of the row means it is shipped;
 * one the row never recorded (a run that failed between the two writes) is recorded then.
 */
export function currentShipment<Row extends ShipmentLike>(
  rows: readonly Row[],
  fulfilments: readonly FulfilmentFacts[]
): CurrentShipment<Row> {
  const none = { row: null, fulfillment_id: null, unrecorded: false }
  const newest = [...rows].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  )[rows.length - 1]
  if (!newest) return { ...none, outcome: null }
  if (newest.stage === "cancelled" || newest.stage === "rto") return { ...none, outcome: newest }
  const own = fulfilmentsOf(newest, fulfilments)
  const live = own.find((fulfilment) => !fulfilment.canceled_at)
  if (live) {
    return {
      row: newest,
      fulfillment_id: live.id,
      unrecorded: newest.fulfillment_id !== live.id,
      outcome: null,
    }
  }
  return own.length > 0
    ? { ...none, outcome: null }
    : { row: newest, fulfillment_id: null, unrecorded: false, outcome: null }
}

/**
 * The consignment's value that the e-way bill stop reads: the issued invoice's total, or before
 * the invoice, the order's total, which the invoice will state.
 */
export function consignmentPaise(invoice: TaxDocumentRow | null, orderTotal: Paise): Paise {
  return invoice ? printableInvoice(invoice).totals.total_paise : orderTotal
}

/** A column of a shipment row that an earlier step of Create shipment stored, for a later step to send on. */
function stored<Column extends keyof BookedShipment>(
  row: Readonly<{ id: string }> & Readonly<Record<Column, string | null>>,
  column: Column
): string {
  const value = row[column]
  if (!value) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Shipment ${row.id} has no ${column}, which an earlier step stores`
    )
  }
  return value
}

/** The row's Shiprocket shipment id, which the courier order step stored, for the AWB, pickup and label. */
export function shiprocketShipmentId(
  row: Readonly<{ id: string; sr_shipment_id: string | null }>
): string {
  return stored(row, "sr_shipment_id")
}

/** What a labelled row booked, which the fulfilment is created with: every column the courier steps filled. */
export function bookedShipment(
  row: Readonly<{ id: string }> & Readonly<Record<keyof BookedShipment, string | null>>
): BookedShipment {
  return {
    sr_order_ref: stored(row, "sr_order_ref"),
    sr_order_id: stored(row, "sr_order_id"),
    sr_shipment_id: stored(row, "sr_shipment_id"),
    awb: stored(row, "awb"),
    tracking_url: stored(row, "tracking_url"),
    label_url: stored(row, "label_url"),
  }
}

/** The parcel as the dialog sent it. */
export type Parcel = ShipmentBodyOutput["parcel"]

export type CourierOrderInput = Readonly<{
  reference: string
  /** When the order was placed: Shiprocket's order date. */
  placed_at: string | Date
  email: string
  address: AddressLike
  payment_method: PaymentProvider
  /** The issued invoice: its number, and the lines and delivery it charged. */
  invoice: Readonly<{
    number: string
    lines: readonly InvoiceLine[]
    shipping: TaxedLine | null
  }>
  parcel: Parcel
  ewaybill_no: string | null
}>

/** What an adhoc order is worth in rupees, its delivery included. */
const worthOf = (order: CourierOrder) => order.sub_total + order.shipping_charges

/** A name as two writings of it compare: case and spaces aside. */
const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase()

/** A mobile number as two writings of it compare, with +91, 0 or nothing before it. */
const tenDigits = (phone: string) => phone.replace(/\D/g, "").slice(-10)

/** An order at Shiprocket, as it is asked whose it is: a live one, or any under a reference. */
type OrderFacts = FoundOrder | OrderUnderReference

/**
 * Whether the order that Shiprocket already holds under a reference is the one that was being booked,
 * its answer lost, and not another's (ADR 0192). Two orders can come to share a reference: the account
 * holds the old store's, numbered alike, and a database brought back from a backup gives a number out
 * again. Taken for ours, the parcel would go to another shopper, and this one's would never leave.
 *
 * Its way to pay and its total must be there, and be this booking's, or its courier collects what the
 * invoice doesn't say. Whose it is, its comment says by the order's own id, which no other order ever
 * has. One without it, such as one of the old store's, must have the PIN code and the buyer's name and
 * phone of this booking, and the minute it was placed when Shiprocket says that in a way that the store
 * can read: a shopper whose order a restore lost orders the same pieces again.
 */
export function isThisBooking(found: OrderFacts, sent: CourierOrder): boolean {
  const booking: Booking = {
    paymentMethod: sent.payment_method,
    total_paise: toPaise(worthOf(sent)),
    pincode: sent.billing_pincode,
    name: `${sent.billing_customer_name} ${sent.billing_last_name}`,
    phone: sent.billing_phone,
    placedAt: sent.order_date,
  }
  if (!found.madeFor) return isBookingOf(found, booking)
  const samePlace = found.pincode === undefined || found.pincode === booking.pincode
  return found.madeFor === sent.comment && isMoneyOf(found, booking) && samePlace
}

/**
 * Whether an order at Shiprocket is the one that this order was booked as from this invoice, once
 * nothing else of the booking is left: the order has been edited or cancelled since (ADR 0192).
 */
export function isBookedFrom(
  found: OrderFacts,
  { payment_method, totals, delivery_address, buyer }: PrintableInvoice,
  order: Readonly<{ id: string; placed_at: string | Date }>
): boolean {
  if (found.madeFor) return found.madeFor === order.id
  const { name, phone, address_lines } = delivery_address ?? buyer
  return isBookingOf(found, {
    paymentMethod: shiprocketMethod(payment_method),
    total_paise: totals.total_paise,
    // An address ends in its city, its state and its PIN code.
    pincode: address_lines.at(-1)?.slice(-6) ?? "",
    ...{ name, phone: phone ?? "" },
    placedAt: orderDate(order.placed_at),
  })
}

type Booking = Required<Pick<FoundOrder, "pincode" | "name" | "phone" | "placedAt">> &
  Readonly<{ paymentMethod: CourierOrder["payment_method"]; total_paise: Paise }>

const isMoneyOf = (found: OrderFacts, sent: Booking): boolean =>
  found.paymentMethod === sent.paymentMethod &&
  found.total !== undefined &&
  toPaise(found.total) === sent.total_paise

const isBookingOf = (found: OrderFacts, sent: Booking): boolean =>
  isMoneyOf(found, sent) &&
  found.pincode === sent.pincode &&
  found.name !== undefined &&
  nameKey(found.name) === nameKey(sent.name) &&
  found.phone !== undefined &&
  tenDigits(found.phone) === tenDigits(sent.phone) &&
  (found.placedAt === undefined || found.placedAt === sent.placedAt)

/** How Shiprocket names a way to pay. */
const shiprocketMethod = (method: PaymentProvider): CourierOrder["payment_method"] =>
  method === "cod" ? "COD" : "Prepaid"

/** When an order was placed, as Shiprocket takes its date: "2026-10-06 11:30", IST. */
function orderDate(placedAt: string | Date): string {
  const placed = new Date(placedAt)
  return `${istDate(placed)} ${formatISTClock(placed)}`
}

/**
 * An order's delivery address as a shipment keeps it, to find that the operator has corrected it in
 * Admin since the courier was told of it (ADR 0192). It only ever answers whether two are the same, so
 * it is kept as a hash.
 */
export function addressKey(address: AddressLike): string {
  const said = [
    ...[address.first_name, address.last_name, address.address_1, address.address_2],
    ...[address.landmark ?? "", address.city, address.province, address.postal_code, address.phone],
  ]
  return createHash("sha256").update(JSON.stringify(said)).digest("hex")
}

/** Another's order under the reference, in the operator's words, and how this one is booked. */
export function anothersOrder(found: OrderFacts, reference: string, next: string): string {
  const facts = [
    "cancelled" in found && found.cancelled && "cancelled",
    found.paymentMethod,
    found.total === undefined ? undefined : formatINR(toPaise(found.total)),
    found.pincode && `to PIN code ${found.pincode}`,
  ].filter(Boolean)
  const which = facts.length > 0 ? ` (${facts.join(", ")})` : ""
  return `Shiprocket already has another order ${reference}${which}, so this one wasn't booked. Look at that order in Shiprocket, then press Create shipment to book this one as ${next}`
}

/** Shiprocket's limit on the billing city. */
const CITY_MAX = 30

/**
 * The adhoc order of a shipment, in the fields of Shiprocket's published API collection: the
 * delivery address as the billing one, since the checkout writes one address to both; each line of
 * the issued invoice with its SKU, HSN, GST rate and its price for one after its discount, taxes
 * included; delivery as the shipping charge; the invoice's number, which Shiprocket prints on its
 * documents; and the parcel in centimetres and kilograms. What the courier collects on delivery is
 * the sub-total and the shipping charge: the invoice's total.
 */
export function courierOrderOf(
  input: CourierOrderInput,
  business: Business = BUSINESS
): CourierOrder {
  const { address, invoice, parcel } = input
  const linesPaise = invoice.lines.reduce((total, line) => total + line.line_total_paise, 0)
  return {
    order_id: input.reference,
    order_date: orderDate(input.placed_at),
    pickup_location: business.shiprocket_pickup_location,
    billing_customer_name: address.first_name,
    billing_last_name: address.last_name,
    billing_address: address.address_1,
    billing_address_2: [address.address_2, address.landmark].filter(Boolean).join(", "),
    billing_city: address.city.slice(0, CITY_MAX).trimEnd(),
    billing_pincode: address.postal_code,
    billing_state: findIndianState(address.province)?.name ?? address.province,
    billing_country: "India",
    billing_email: input.email,
    billing_phone: indianMobileDigits(address.phone),
    shipping_is_billing: true,
    order_items: invoice.lines.map((line, index) => ({
      name: line.description,
      sku: line.sku ?? `${input.reference}-${index + 1}`,
      units: line.quantity,
      selling_price: toRupees(Math.round(line.line_total_paise / line.quantity) as Paise),
      tax: percentFromRateBp(line.rate_bp),
      hsn: line.hsn,
    })),
    payment_method: shiprocketMethod(input.payment_method),
    shipping_charges: toRupees(invoice.shipping?.line_total_paise ?? (0 as Paise)),
    sub_total: toRupees(linesPaise as Paise),
    length: parcel.length_cm,
    breadth: parcel.width_cm,
    height: parcel.height_cm,
    weight: parcel.weight_g / 1000,
    invoice_number: invoice.number,
    ...(input.ewaybill_no ? { ewaybill_no: input.ewaybill_no } : {}),
  }
}
