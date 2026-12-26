import {
  CREDIT_NOTE_REASON_NAMES,
  EWAY_BILL_THRESHOLD_PAISE,
  ShipmentBody,
  formatDay,
  formatFullDate,
  formatINR,
  formatINRWithPaise,
  formatISTClock,
  istDate,
  type OrderOperationsDTO,
  type ShipmentBodyInput,
  type ShipmentStage,
} from "@artisankatha/shared"
import type { HttpTypes } from "@medusajs/framework/types"

// The Order operations widget's words and its Create shipment form (ADR 0141): what each shipment
// stage reads as, a cancelled order's line and what it has still to refund, the lines of a refund that waits
// for the operator (ADRs 0199 and 0200), a credit note's line and each document's download (ADR 0144), what
// the widget reads the order again on, the parcel fields the dialog opens with, and the body it posts. The
// rules stay with the shared `ShipmentBody` and the route: the form reads the schema before a press only to
// name, in the dialog's words, what the route would refuse.

/** Where a shipment stands, as the operator reads it. */
export const STAGE_LABELS: Record<ShipmentStage, string> = {
  draft: "Invoice issued, courier not booked yet",
  order_created: "Shiprocket order created",
  awb_assigned: "AWB assigned",
  pickup_requested: "Pickup requested",
  label_ready: "Label ready",
  rto: "Returned to origin",
  cancelled: "Cancelled",
}

/** "₹50,000": the consignment value an e-way bill is needed from. */
export const EWAY_BILL_THRESHOLD = formatINR(EWAY_BILL_THRESHOLD_PAISE)

/** An instant as the order page holds it: HttpTypes names a Date, and the page's JSON a string. */
type Instant = string | Date | null | undefined

/** Some of one of Medusa's types, as the page holds it: each one optional, a date as an instant. */
type AsLoaded<T> = { readonly [K in keyof T]?: T[K] extends Date | null ? Instant : T[K] }

/** The order as Medusa's order page loads it, in the parts a native action on the page changes. */
type OrderAsLoaded = AsLoaded<Pick<HttpTypes.AdminOrder, "status">> &
  Readonly<{
    /** The page loads it, though HttpTypes' AdminOrder leaves it out. */
    canceled_at?: Instant
    items?: readonly Readonly<{
      detail?: Partial<
        Record<
          "return_requested_quantity" | "return_received_quantity" | "return_dismissed_quantity",
          unknown
        >
      > | null
    }>[]
    fulfillments?: readonly (Pick<HttpTypes.AdminOrderFulfillment, "id"> &
      AsLoaded<
        Pick<HttpTypes.AdminOrderFulfillment, "shipped_at" | "delivered_at" | "canceled_at">
      >)[]
    payment_collections?: readonly Readonly<{
      payments?: readonly Readonly<{ refunds?: readonly Pick<HttpTypes.AdminRefund, "id">[] }>[]
    }>[]
  }>

const instantOf = (at: Instant) => (at ? new Date(at).toISOString() : null)

/**
 * What the widget reads its order again on: the parts of the order that Medusa's order page loads
 * and its own actions change, so a native Cancel on a fulfilment, Mark as delivered, Cancel order,
 * a new fulfilment, a refund or a received return reads the widget again when the page reads the order
 * again. The page never loads the order's updated_at.
 */
export function orderStateOf(order: OrderAsLoaded) {
  return {
    status: order.status ?? null,
    canceled_at: instantOf(order.canceled_at),
    fulfilments: (order.fulfillments ?? []).map((fulfilment) => [
      fulfilment.id,
      instantOf(fulfilment.shipped_at),
      instantOf(fulfilment.delivered_at),
      instantOf(fulfilment.canceled_at),
    ]),
    returned: (order.items ?? []).map(({ detail }) =>
      [
        detail?.return_requested_quantity,
        detail?.return_received_quantity,
        detail?.return_dismissed_quantity,
      ].map((pieces) => Number(pieces ?? 0))
    ),
    refunds: (order.payment_collections ?? []).flatMap((collection) =>
      (collection.payments ?? []).flatMap((payment) =>
        (payment.refunds ?? []).map((refund) => refund.id)
      )
    ),
  }
}

/** "6 October 2026, 11:30": an instant as the operator reads it, in IST. */
export function whenOf(instant: string): string {
  const at = new Date(instant)
  return `${formatFullDate(istDate(at))}, ${formatISTClock(at)}`
}

/**
 * A cancelled order's line, in place of the delivery promise and the phone confirmation, or null
 * while the order stands: a cancelled order has nothing to ship.
 */
export function cancelledLineOf(dto: OrderOperationsDTO): string | null {
  return dto.cancelled_at
    ? `This order was cancelled on ${formatDay(istDate(new Date(dto.cancelled_at)))}, so there's nothing to ship.`
    : null
}

/**
 * What a cancelled order has still to refund, and who sends it: the store by itself, or the operator once it
 * has stopped trying (ADR 0200).
 */
export function stillToRefundLineOf({
  amount_paise,
  tries_again,
}: NonNullable<OrderOperationsDTO["still_to_refund"]>): string {
  const next = tries_again
    ? "The store tries again by itself."
    : "The store has stopped trying. Press Refund."
  return `${formatINR(amount_paise)} still to refund. ${next}`
}

/**
 * What to do about a parcel that the courier brought back, until its pieces are received, or null (ADR
 * 0192). An order paid online has its money to give back then, or what of it hasn't gone back yet. A
 * cash order's nobody paid.
 */
export function cameBackLineOf({ came_back, payment }: OrderOperationsDTO): string | null {
  if (!came_back) return null
  const pieces = came_back.pieces === 1 ? "piece" : `${came_back.pieces} pieces`
  const refund = payment.refunds.length > 0 ? "what the shopper hasn't had back" : "the shopper"
  const then = payment.method === "razorpay" ? `, then refund ${refund}` : ""
  return `The courier brought this parcel back to the warehouse. Receive its ${pieces}${then}.`
}

/**
 * A refund that Razorpay took and then failed, which nothing sends again but the operator's press (ADR
 * 0199): what of it is still to go, what went back from Razorpay's dashboard that may have been for it, and
 * whether the operator hears no more of it (ADR 0200).
 */
export function failedRefundLineOf({
  amount_paise,
  beside_paise,
  dismissed_at,
}: NonNullable<OrderOperationsDTO["failed_refunds"]>[number]): string {
  const amount = formatINR(amount_paise)
  return [
    `Razorpay took a refund and failed it afterwards, so ${amount} is still to go to the shopper. The store doesn't send it by itself.`,
    beside_paise !== undefined &&
      `${formatINR(beside_paise)} went back from Razorpay's dashboard as well, which may have been for it too, so send it again only if the ${amount} is still to go.`,
    dismissed_at &&
      `Its daily report was dismissed on ${formatDay(istDate(new Date(dismissed_at)))}.`,
  ]
    .filter(Boolean)
    .join(" ")
}

/**
 * A refund pressed in Admin that never reached Razorpay (ADR 0200): when it was pressed, and what went back
 * from Razorpay's dashboard since that may have been for it.
 */
export function unsentRefundLineOf({
  amount_paise,
  asked_at,
  beside_paise,
}: NonNullable<OrderOperationsDTO["unsent_refunds"]>[number]): string {
  const amount = formatINR(amount_paise)
  const said = `The ${amount} refund pressed in Admin on ${whenOf(asked_at)}, never reached Razorpay`
  return beside_paise === undefined
    ? `${said}, so nothing went. Press Refund again if it is still to go.`
    : `${said}. ${beside_paise.map(formatINR).join(" and ")} went back from Razorpay's dashboard since, which may have been for it too, so press Refund for the ${amount} only if it is still to go as well.`
}

/**
 * Admin's own page that receives a return, from the address of the order's page, which a drawer can have
 * added to.
 */
export function receiveReturnPath(page: string, orderId: string, returnId: string): string {
  const [orders] = page.split(`/${orderId}`)
  return `${orders}/${orderId}/returns/${returnId}/receive`
}

/**
 * A credit note's line, as the operator reads it: why it was issued, and what it takes back, with
 * its paise as the note's PDF writes it, so the two match at a glance.
 */
export function creditNoteLineOf(note: OrderOperationsDTO["credit_notes"][number]): string {
  return `${CREDIT_NOTE_REASON_NAMES[note.reason]}, ${formatINRWithPaise(note.total_paise)}`
}

/**
 * Where the widget downloads one of the order's documents: its invoice, or a credit note named by
 * its number, since an order may have several.
 */
export function documentHref(
  orderId: string,
  document: Readonly<{ kind: "invoice" } | { kind: "credit_note"; number: string }>
): string {
  const path = `/admin/orders/${orderId}/documents/${document.kind}`
  return document.kind === "credit_note"
    ? `${path}?number=${encodeURIComponent(document.number)}`
    : path
}

export const PARCEL_FIELDS = ["weight_g", "length_cm", "width_cm", "height_cm"] as const

type ParcelField = (typeof PARCEL_FIELDS)[number]

export const PARCEL_LABELS: Record<ParcelField, string> = {
  weight_g: "Weight (g)",
  length_cm: "Length (cm)",
  width_cm: "Width (cm)",
  height_cm: "Height (cm)",
}

/** The dialog's fields in the order it shows them: the parcel, the e-way bill number, the tick. */
export const SHIPMENT_FIELDS = [...PARCEL_FIELDS, "ewaybill_no", "cod_confirmed"] as const

export type ShipmentField = (typeof SHIPMENT_FIELDS)[number]

/** A field's id in the dialog. */
export const shipmentFieldId = (field: ShipmentField) => `oo-${field}`

export type ShipmentForm = {
  parcel: Record<ParcelField, string>
  ewaybill_no: string
  cod_confirmed: boolean
}

/**
 * The dialog as it opens: the parcel summed from the variants, the e-way bill number already
 * entered, nothing ticked.
 */
export function shipmentFormOf(dto: OrderOperationsDTO): ShipmentForm {
  return {
    parcel: Object.fromEntries(
      PARCEL_FIELDS.map((field) => [field, String(dto.parcel[field] ?? "")])
    ) as Record<ParcelField, string>,
    ewaybill_no: dto.shipment?.ewaybill_no ?? "",
    cod_confirmed: false,
  }
}

/** Whether the operator changed the dialog since it opened, so closing it asks first. */
export function shipmentFormChanged(form: ShipmentForm, dto: OrderOperationsDTO): boolean {
  const opened = shipmentFormOf(dto)
  return (
    PARCEL_FIELDS.some((field) => form.parcel[field] !== opened.parcel[field]) ||
    form.ewaybill_no !== opened.ewaybill_no ||
    form.cod_confirmed !== opened.cod_confirmed
  )
}

/** What to fix before a press, by field. */
export type ShipmentProblems = Partial<Record<ShipmentField, string>>

export type ShipmentSubmission =
  | Readonly<{ ok: true; body: ShipmentBodyInput }>
  | Readonly<{ ok: false; problems: ShipmentProblems }>

const PROBLEM_OF: Record<ShipmentField, string> = {
  ...(Object.fromEntries(
    PARCEL_FIELDS.map((field) => [
      field,
      `${PARCEL_LABELS[field]} must be a whole number of at least 1`,
    ])
  ) as Record<ParcelField, string>),
  ewaybill_no: "The e-way bill number has 12 digits",
  cod_confirmed: "Confirm the order with the buyer by phone, then tick Confirmed by phone",
}

const isShipmentField = (field: unknown): field is ShipmentField =>
  SHIPMENT_FIELDS.some((known) => known === field)

/**
 * The body the dialog posts, or what to fix first, by field, in the dialog's own words. The body is
 * built from the dialog's fields alone, so every refusal of the schema names one of them.
 */
export function shipmentBodyOf(form: ShipmentForm, dto: OrderOperationsDTO): ShipmentSubmission {
  const ewaybill = form.ewaybill_no.trim()
  const body: ShipmentBodyInput = {
    parcel: Object.fromEntries(
      PARCEL_FIELDS.map((field) => {
        const value = form.parcel[field].trim()
        return [field, value === "" ? Number.NaN : Number(value)]
      })
    ) as ShipmentBodyInput["parcel"],
    ...(ewaybill === "" ? {} : { ewaybill_no: ewaybill }),
    ...(dto.cod_confirmation_required ? { cod_confirmed: form.cod_confirmed } : {}),
  }
  const problems: ShipmentProblems = {}
  const parsed = ShipmentBody.safeParse(body)
  for (const issue of parsed.success ? [] : parsed.error.issues) {
    // A parcel's measure is at parcel.<field>, the e-way bill number at the top.
    const field = issue.path.at(-1)
    if (isShipmentField(field)) problems[field] = PROBLEM_OF[field]
  }
  if (dto.cod_confirmation_required && !form.cod_confirmed) {
    problems.cod_confirmed = PROBLEM_OF.cod_confirmed
  }
  return Object.keys(problems).length > 0 ? { ok: false, problems } : { ok: true, body }
}
