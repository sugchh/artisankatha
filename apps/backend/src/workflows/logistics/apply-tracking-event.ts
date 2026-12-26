import {
  WorkflowResponse,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  createOrderShipmentWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
  releaseLockStep,
} from "@medusajs/medusa/core-flows"

import type { CourierEvent } from "../../modules/logistics/tracking"
import { confirmTrackingStep } from "./steps/confirm-tracking"
import { readTrackingEventStep, type TrackingEventRead } from "./steps/read-tracking-event"
import { recordTrackingStatusStep } from "./steps/record-tracking-status"

// A courier event (ADR 0143), one at a time per AWB under the lock `courier:<awb>`; what it does
// is planTrackingEvent's. createOrderShipmentWorkflow is handed back the fulfilment's one label,
// since a shipment replaces the fulfilment's labels with those it is given. The last status is
// written last, so an event whose move failed is tried again when Shiprocket repeats it. The
// workflow takes its own lock, so it never runs as a step of another workflow.

/** How long an event waits for another event of the same parcel. */
const LOCK_TIMEOUT_S = 30
/** Longer than the tracking read with its retry and Medusa's two workflows. */
const LOCK_TTL_S = 60

export const applyTrackingEventWorkflow = createWorkflow(
  "apply-tracking-event",
  function (input: CourierEvent) {
    const key = transform({ input }, ({ input }) => `courier:${input.awb}`)
    acquireLockStep({ key, timeout: LOCK_TIMEOUT_S, ttl: LOCK_TTL_S })

    const read = readTrackingEventStep(input)

    when("confirm-tracking", { read }, ({ read }) => read.confirm !== null).then(() => {
      confirmTrackingStep(
        transform({ read }, ({ read }) => ({
          awb: read.awb,
          label: read.label,
          family: read.confirm!,
        }))
      )
    })
    when("ship-fulfilment", { read }, ({ read }) => read.action === "ship").then(() => {
      createOrderShipmentWorkflow.runAsStep({
        input: transform({ read }, ({ read }) => ({
          order_id: read.order_id!,
          fulfillment_id: read.fulfilment!.id,
          items: read.fulfilment!.items,
          labels: read.fulfilment!.labels,
        })),
      })
    })
    when("deliver-fulfilment", { read }, ({ read }) => read.action === "deliver").then(() => {
      markOrderFulfillmentAsDeliveredWorkflow.runAsStep({
        input: transform({ read }, ({ read }) => ({
          orderId: read.order_id!,
          fulfillmentId: read.fulfilment!.id,
        })),
      })
    })
    const changes = ({ read }: { read: TrackingEventRead }) =>
      read.record || read.stage !== null || read.returning_at !== null
    when("record-status", { read }, changes).then(() => {
      recordTrackingStatusStep(
        transform({ read }, ({ read }) => ({
          shipment_id: read.shipment_id!,
          label: read.label,
          at: read.at,
          record: read.record,
          returning_at: read.returning_at,
          stage: read.stage,
        }))
      )
    })

    releaseLockStep({ key }).config({ continueOnPermanentFailure: true })
    return new WorkflowResponse(
      transform({ read }, ({ read }) => ({
        outcome: read.outcome,
        order_id: read.order_id,
        undelivered: read.undelivered,
      }))
    )
  }
)
