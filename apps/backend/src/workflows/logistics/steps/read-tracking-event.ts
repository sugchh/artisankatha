import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { openChangeOf } from "../../../lib/open-changes"
import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import {
  PARCEL_FULFILMENT_FIELDS,
  fulfilmentFacts,
  fulfilmentsOf,
  type FulfilmentRow,
} from "../../../modules/logistics/shipping"
import {
  courierEventTime,
  planTrackingEvent,
  returningAtAfter,
  type AppliedTrackingPlan,
  type CourierEvent,
} from "../../../modules/logistics/tracking"
import { WAITS_FOR_CHANGE } from "../../../modules/logistics/waiting-scans"

type Label = { tracking_number: string; tracking_url: string; label_url: string }

/** What a courier event does, read under the AWB's lock. */
export type TrackingEventRead = Pick<
  AppliedTrackingPlan,
  "action" | "confirm" | "stage" | "record"
> & {
  outcome: "unknown_awb" | "repeat" | "apply"
  /** The parcel came back to origin, and the order reads as delivered. */
  undelivered: boolean
  /** What the shipment keeps as the start of its parcel's way back, as an ISO instant, when it changes. */
  returning_at: string | null
  awb: string
  label: string
  /** When the courier reported the status, as an ISO instant. */
  at: string
  shipment_id: string | null
  order_id: string | null
  /** The shipment's standing fulfilment: its order lines and its one label, which a shipment keeps. */
  fulfilment: { id: string; items: { id: string; quantity: number }[]; labels: Label[] } | null
}

const ORDER_FIELDS = [
  "id",
  ...PARCEL_FULFILMENT_FIELDS,
  "fulfillments.items.line_item_id",
  "fulfillments.items.quantity",
] as const

/** A fulfilment as ORDER_FIELDS reads it: the parcel's fields, and its order lines. */
type TrackedFulfilmentRow = FulfilmentRow &
  Readonly<{
    items?: readonly ({ line_item_id?: string | null; quantity: unknown } | null)[] | null
  }>

/** The fulfilment's whole labels, as Medusa's createOrderShipmentWorkflow takes them back. */
function wholeLabels(fulfilment: TrackedFulfilmentRow): Label[] {
  return (fulfilment.labels ?? []).flatMap((entry) =>
    typeof entry?.tracking_number === "string" &&
    typeof entry.tracking_url === "string" &&
    typeof entry.label_url === "string"
      ? [
          {
            tracking_number: entry.tracking_number,
            tracking_url: entry.tracking_url,
            label_url: entry.label_url,
          },
        ]
      : []
  )
}

// An AWB the store never booked (a return the operator booked in Shiprocket's panel, or
// Shiprocket's own test of the webhook) changes nothing (ADR 0143).
export const readTrackingEventStep = createStep(
  "read-tracking-event",
  async ({ awb, label, timestamp, received }: CourierEvent, { container }) => {
    const at = courierEventTime(timestamp, received ? new Date(received) : now())
    const none: TrackingEventRead = {
      outcome: "unknown_awb",
      awb,
      label,
      at: at.toISOString(),
      shipment_id: null,
      order_id: null,
      action: null,
      confirm: null,
      stage: null,
      record: false,
      undelivered: false,
      returning_at: null,
      fulfilment: null,
    }

    const [row] = await container
      .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
      .listShipments({ awb })
    if (!row) return new StepResponse(none)

    const { data: orders } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: [...ORDER_FIELDS],
      filters: { id: row.order_id },
    })
    // Typed by hand: the check runs without Medusa's generated types too.
    const order = orders[0] as
      Readonly<{ fulfillments?: readonly (TrackedFulfilmentRow | null)[] | null }> | undefined
    const fulfilments = (order?.fulfillments ?? []).flatMap((fulfilment) =>
      fulfilment ? [{ ...fulfilment, ...fulfilmentFacts(fulfilment) }] : []
    )
    const live = fulfilmentsOf(row, fulfilments).find((fulfilment) => !fulfilment.canceled_at)
    const read = { ...none, shipment_id: row.id, order_id: row.order_id }

    const dates = live
      ? { shipped_at: live.shipped_at ?? null, delivered_at: live.delivered_at ?? null }
      : null
    const plan = planTrackingEvent(row, dates, { label, at })
    if (plan.kind === "repeat") return new StepResponse({ ...read, outcome: "repeat" as const })
    if (plan.kind === "unfulfilled") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Shiprocket reports ${label} for AWB ${awb}, whose shipment ${row.sr_order_ref} has no live fulfilment to move`
      )
    }
    const open = plan.action && (await openChangeOf(container, row.order_id))
    if (open) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `The order of ${row.sr_order_ref} has ${open} that isn't finished, so ${label} can't be written on it. Confirm it or cancel it in Admin, and the store writes it by itself within a few minutes`,
        WAITS_FOR_CHANGE
      )
    }
    return new StepResponse<TrackingEventRead>({
      ...read,
      outcome: "apply",
      action: plan.action,
      confirm: plan.confirm,
      stage: plan.stage,
      record: plan.record,
      undelivered: plan.undelivered === true,
      returning_at: returningAtAfter(row, dates, { label, at })?.toISOString() ?? null,
      fulfilment: live
        ? {
            id: live.id,
            items: (live.items ?? []).flatMap((item) =>
              item?.line_item_id ? [{ id: item.line_item_id, quantity: Number(item.quantity) }] : []
            ),
            labels: wholeLabels(live),
          }
        : null,
    })
  }
)
