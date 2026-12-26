import { fromISTParts, type CourierEventOrder, type ShipmentStage } from "@artisankatha/shared"

import type { ParcelShipmentRow } from "./shipping"

// The rules of a courier event that need no database and no courier (ADR 0143): Shiprocket's status
// labels mapped by their words, never by a numeric id, since the ids differ between its endpoints;
// the time the courier reported; and what one event does to a shipment and its fulfilment. Picked
// up and Shipped ship the fulfilment once. Delivered, once Shiprocket's tracking read confirms it,
// delivers it once. RTO delivered, confirmed the same way, and Cancelled for a shipment with no
// standing fulfilment set the shipment's stage: a standing fulfilment records its own cancellation,
// which the operator makes in Admin. A parcel that comes back to origin after a scan said delivered is
// told to the operator (ADR 0192). A label of the way back, by an exact list, keeps when the parcel turned
// round, which the shopper reads (ADR 0206). Every other label is only kept as the last status, never
// guessed from a word it contains. A label that repeats the last status is ignored, unless the fulfilment
// has nothing of what it says, and the last status never moves back in time, though an older event still moves the fulfilment, so an event
// that arrives late is not lost.

/** What a courier status label means for the store. Every other label is only kept. */
export type CourierStatusFamily = "shipped" | "delivered" | "rto_delivered" | "cancelled"

/**
 * The family of each Shiprocket label that has one, in one spelling (`courierLabelKey`), as its
 * tracking tables name them.
 */
const FAMILY_OF_LABEL: ReadonlyMap<string, CourierStatusFamily> = new Map([
  ["PICKED UP", "shipped"],
  ["SHIPPED", "shipped"],
  ["DELIVERED", "delivered"],
  ["RTO DELIVERED", "rto_delivered"],
  ["RTO ACKNOWLEDGED", "rto_delivered"],
  ["CANCELED", "cancelled"],
  ["CANCELLED", "cancelled"],
  ["CANCELLED BEFORE DISPATCHED", "cancelled"],
])

/**
 * The labels of a parcel that the courier is bringing back, in one spelling (`courierLabelKey`): each is a
 * status that Shiprocket's documents describe so, as its webhook, its shipments and its tracking read
 * write it (ADR 0206). Any other label starts no way back.
 */
const RETURN_LABELS: ReadonlySet<string> = new Set([
  "RTO INITIATED",
  "RTO IN TRANSIT",
  "RTO IN-TRANSIT",
  "RTO IN INTRANSIT",
  "RTO NDR",
  "RTO OFD",
  "REACHED BACK AT SELLER CITY",
  "REACHED BACK AT THE SELLER CITY",
  "RTO DELIVERED",
  "RTO ACKNOWLEDGED",
])

/** One spelling of a label: the webhook says "PICKED UP", the tracking read "Picked Up", a table "PICKED_UP". */
function courierLabelKey(label: string): string {
  return label.replaceAll("_", " ").replace(/\s+/g, " ").trim().toUpperCase()
}

/** The family of a Shiprocket status label, or null for a label that is only kept. */
export function courierStatusFamily(label: string): CourierStatusFamily | null {
  return FAMILY_OF_LABEL.get(courierLabelKey(label)) ?? null
}

/** A parcel that the courier couldn't deliver: on its way back to the warehouse, or there. */
export type WayBack = "returning" | "returned"

/** What a shipment row says of its parcel's way back. */
export type ReturnFacts = Pick<
  ParcelShipmentRow,
  "stage" | "last_status_label" | "last_status_at" | "returning_at"
>

/**
 * When the courier first said that a parcel comes back, or null when it never did. A row from before the
 * store kept that time has the label alone, while no later scan took its place.
 */
function turnedRoundAt(row: ReturnFacts): Date | null {
  if (row.returning_at) return new Date(row.returning_at)
  const { last_status_label: label, last_status_at: at } = row
  return label && at && RETURN_LABELS.has(courierLabelKey(label)) ? new Date(at) : null
}

/**
 * Whether a parcel comes back or is back, or null for one that does neither. One that turned round and
 * was delivered after all doesn't come back, and one that a scan had said was delivered can.
 */
export function wayBackOf(
  row: ReturnFacts,
  { delivered_at }: Readonly<{ delivered_at?: string | Date | null }>
): WayBack | null {
  if (row.stage === "rto") return "returned"
  const since = turnedRoundAt(row)
  return since && (!delivered_at || since > new Date(delivered_at)) ? "returning" : null
}

/**
 * The time that a scan leaves a shipment to keep as the start of its parcel's way back, or null when it
 * changes nothing there: the scan's own when it is the first of the way back, late or not, and the last
 * label's when that is all the row had, and this scan's label is about to take its place.
 */
export function returningAtAfter(
  row: ReturnFacts,
  fulfilment: TrackedFulfilment | null,
  { label, at }: TrackingEvent
): Date | null {
  const turnsRound = RETURN_LABELS.has(courierLabelKey(label)) && !wayBackOf(row, fulfilment ?? {})
  if (turnsRound) return at
  return row.returning_at ? null : turnedRoundAt(row)
}

// Shiprocket writes its times in IST without a zone: the webhook's `current_timestamp` day first
// ("23 05 2023 11:43:52"), its scans and the tracking read year first ("2023-05-19 11:59:16").
const DAY_FIRST = /^(\d{2}) (\d{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2})$/
const YEAR_FIRST = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/

/** When the courier reported a status: Shiprocket's IST time, or when the event arrived if it states none that reads. */
export function courierEventTime(timestamp: string | null, received: Date): Date {
  const text = timestamp?.trim() ?? ""
  const dayFirst = DAY_FIRST.exec(text)
  const yearFirst = YEAR_FIRST.exec(text)
  const parts = dayFirst
    ? [dayFirst[3], dayFirst[2], dayFirst[1], dayFirst[4], dayFirst[5], dayFirst[6]]
    : yearFirst?.slice(1)
  if (!parts) return received
  const [year, month, day, hour, minute, second] = parts.map(Number)
  return fromISTParts({ year, month, day, hour, minute, second }) ?? received
}

/** The shipment row as an event reads it. */
export type TrackedShipment = Pick<
  ParcelShipmentRow,
  "stage" | "last_status_label" | "last_status_at"
>

/** The shipment's standing fulfilment as an event reads it. */
export type TrackedFulfilment = Readonly<{
  shipped_at: string | Date | null
  delivered_at: string | Date | null
}>

export type TrackingEvent = Readonly<{ label: string; at: Date }>

/** A courier event that names its parcel and its status, with Shiprocket's IST time for it if any. */
export type CourierEvent = Readonly<{
  awb: string
  label: string
  timestamp: string | null
  /** When the store was told, as an ISO instant, for one that it takes later. */
  received?: string
  /** The order at Shiprocket that it is of, which says whose an AWB is that no shipment has (ADR 0207). */
  order?: CourierEventOrder
}>

/** What one courier event does. */
export type TrackingPlan =
  /** The label repeats the last status: nothing happens. */
  | Readonly<{ kind: "repeat" }>
  /** A shipped or delivered label for a shipment with no standing fulfilment: nothing in Medusa to move. */
  | Readonly<{ kind: "unfulfilled" }>
  | Readonly<{
      kind: "apply"
      /** Medusa's createOrderShipmentWorkflow, or its markOrderFulfillmentAsDeliveredWorkflow. */
      action: "ship" | "deliver" | null
      /** The family Shiprocket's tracking read must report before anything moves. */
      confirm: "delivered" | "rto_delivered" | null
      /** The courier's outcome the shipment's stage becomes: `rto`, or `cancelled` for a shipment with no standing fulfilment. */
      stage: Extract<ShipmentStage, "rto" | "cancelled"> | null
      /** Whether the label becomes the last status: false for an event older than it. */
      record: boolean
      /** The parcel came back to origin, and the order reads as delivered: the operator is told. */
      undelivered?: true
    }>

/** What a courier event that is not ignored does. */
export type AppliedTrackingPlan = Extract<TrackingPlan, Readonly<{ kind: "apply" }>>

/**
 * Whether the fulfilment has nothing of what the last status said: the answer to the write of that status
 * was lost, so Medusa undid what the scan had moved, and the status stayed (ADR 0192).
 */
const isUndone = (family: CourierStatusFamily | null, fulfilment: TrackedFulfilment | null) =>
  !!fulfilment &&
  !fulfilment.delivered_at &&
  (family === "delivered" || (family === "shipped" && !fulfilment.shipped_at))

/** What a courier event does to a shipment and its standing fulfilment (null when it has none). */
export function planTrackingEvent(
  shipment: TrackedShipment,
  fulfilment: TrackedFulfilment | null,
  event: TrackingEvent
): TrackingPlan {
  const family = courierStatusFamily(event.label)
  if (
    shipment.last_status_label !== null &&
    courierLabelKey(shipment.last_status_label) === courierLabelKey(event.label) &&
    !isUndone(family, fulfilment)
  ) {
    return { kind: "repeat" }
  }
  const record =
    shipment.last_status_at === null ||
    event.at.getTime() >= new Date(shipment.last_status_at).getTime()
  const none = { kind: "apply", action: null, confirm: null, stage: null, record } as const

  switch (family) {
    case "shipped":
      if (!fulfilment) return { kind: "unfulfilled" }
      return fulfilment.shipped_at || fulfilment.delivered_at ? none : { ...none, action: "ship" }
    case "delivered":
      if (!fulfilment) return { kind: "unfulfilled" }
      return fulfilment.delivered_at ? none : { ...none, action: "deliver", confirm: "delivered" }
    case "rto_delivered":
      if (shipment.stage === "rto") return none
      return {
        ...none,
        confirm: "rto_delivered",
        stage: "rto",
        ...(fulfilment?.delivered_at ? { undelivered: true } : {}),
      }
    case "cancelled":
      return shipment.stage === "cancelled" || fulfilment ? none : { ...none, stage: "cancelled" }
    default:
      return none
  }
}

/**
 * The courier's last status a shipment row keeps, as its scan worded it and when, or null before
 * the first scan.
 */
export function lastStatusOf(
  row: Pick<ParcelShipmentRow, "last_status_label" | "last_status_at">
): Readonly<{ label: string; at: string }> | null {
  return row.last_status_label && row.last_status_at
    ? { label: row.last_status_label, at: new Date(row.last_status_at).toISOString() }
    : null
}
