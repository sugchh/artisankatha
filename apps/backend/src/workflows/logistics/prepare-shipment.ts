import {
  WorkflowResponse,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  createOrderFulfillmentWorkflow,
  releaseLockStep,
} from "@medusajs/medusa/core-flows"

import { bookedShipment, type Parcel } from "../../modules/logistics/shipping"
import { issueInvoiceStep } from "../invoicing/steps/issue-invoice"
import { assignAwbStep } from "./steps/assign-awb"
import { confirmCodStep } from "./steps/confirm-cod"
import { createCourierOrderStep } from "./steps/create-courier-order"
import { decideBookingStep } from "./steps/decide-booking"
import { generateLabelStep } from "./steps/generate-label"
import { openShipmentStep } from "./steps/open-shipment"
import { readShipmentPlanStep } from "./steps/read-shipment-plan"
import { openCashPaymentStep } from "./steps/open-cash-payment"
import { recordFulfillmentStep } from "./steps/record-fulfillment"
import { requestPickupStep } from "./steps/request-pickup"
import { withdrawOutgrownStep } from "./steps/withdraw-outgrown"

// Create shipment (ADR 0141): one order of steps for every shipment, started or resumed when the
// operator presses Create shipment or Resume shipment in the Order operations widget. For cash on
// delivery, "Confirmed by phone" is kept on the order; the GST invoice is issued (or the one the
// order has is taken); the shipment row is opened; a consignment of ₹50,000 or more stops until the
// e-way bill number made from that invoice is entered; then come Shiprocket's adhoc order with the
// invoice's number, the AWB, the pickup and the label; and only then Medusa's own
// `createOrderFulfillmentWorkflow`, whose Shiprocket provider returns the kept AWB and label as the
// fulfilment's data and label. Each step stores its id on the row and is skipped on resume, so a
// failure costs no second invoice number, courier order or AWB. Nothing before the fulfilment is
// compensated: the invoice keeps its number, and a step outside the store is never rolled back. An
// order that was edited since its first press starts again, with a new invoice and courier order in
// place of those it has outgrown, and a cash order edited before its parcel gets the payment that its
// cash is recorded on (ADR 0171). One press at a time for an order, under the lock `shipment:<order id>`, which a failed press releases
// through the lock step's compensation. The workflow takes its own lock, so it runs only on its
// own, never as a step of another workflow.

export type PrepareShipmentInput = {
  order_id: string
  parcel: Parcel
  /** The e-way bill number the dialog sent, or null. */
  ewaybill_no: string | null
  /** The dialog's "Confirmed by phone". */
  cod_confirmed: boolean
  /** The operator who pressed Create shipment: the fulfilment's creator. */
  user_id: string
}

/** How long a press waits for another press of the same order. */
const LOCK_TIMEOUT_S = 60
/** Longer than the five Shiprocket calls with their retries and time limits. */
const LOCK_TTL_S = 120

const shipmentLockKey = (orderId: string) => `shipment:${orderId}`

export const prepareShipmentWorkflow = createWorkflow(
  "prepare-shipment",
  function (input: PrepareShipmentInput) {
    const key = transform({ input }, ({ input }) => shipmentLockKey(input.order_id))
    acquireLockStep({ key, timeout: LOCK_TIMEOUT_S, ttl: LOCK_TTL_S })

    const plan = readShipmentPlanStep(
      transform({ input }, ({ input }) => ({ order_id: input.order_id }))
    )
    confirmCodStep(
      transform({ plan, input }, ({ plan, input }) => ({
        plan,
        cod_confirmed: input.cod_confirmed,
      }))
    )
    withdrawOutgrownStep(transform({ plan }, ({ plan }) => ({ outgrown: plan.outgrown })))
    const invoice = issueInvoiceStep(
      transform({ plan }, ({ plan }) => ({
        order_id: plan.order_id,
        replaces: plan.outgrown_invoice_id,
      }))
    )
    openCashPaymentStep(plan)
    const shipment = openShipmentStep(
      transform({ plan, input }, ({ plan, input }) => ({
        plan,
        ewaybill_no: input.ewaybill_no,
      }))
    )

    const book = decideBookingStep(
      transform({ plan, invoice, shipment }, ({ plan, invoice, shipment }) => ({
        plan,
        invoice,
        shipment,
      }))
    )
    const labelled = when("book-courier", { book }, ({ book }) => book).then(() => {
      const ordered = createCourierOrderStep(
        transform({ shipment, plan, invoice, input }, ({ shipment, plan, invoice, input }) => ({
          shipment,
          plan,
          invoice,
          parcel: input.parcel,
        }))
      )
      return generateLabelStep(requestPickupStep(assignAwbStep(ordered)))
    })

    const booking = transform({ labelled, plan, input }, ({ labelled, plan, input }) => {
      if (!labelled || labelled.fulfillment_id) return null
      return {
        shipment_id: labelled.id,
        input: {
          order_id: plan.order_id,
          items: plan.items,
          created_by: input.user_id,
          additional_data: { shipment: bookedShipment(labelled) },
        },
      }
    })
    // From here a failure must not compensate the fulfilment, since cancelling it cancels the
    // Shiprocket order through the provider. So the steps after it go on through a failure, and the
    // next read finds the fulfilment by the row's AWB.
    when("book-fulfillment", { booking }, ({ booking }) => booking !== null).then(() => {
      const fulfillment = createOrderFulfillmentWorkflow.runAsStep({
        input: transform({ booking }, ({ booking }) => booking!.input),
      })
      recordFulfillmentStep(
        transform({ booking, fulfillment }, ({ booking, fulfillment }) => ({
          shipment_id: booking!.shipment_id,
          fulfillment_id: fulfillment.id,
        }))
      ).config({ continueOnPermanentFailure: true })
    })
    // A run that created the fulfilment and failed before recording it.
    when(
      "unrecorded-fulfillment",
      { plan },
      ({ plan }) => plan.unrecorded_fulfillment_id !== null
    ).then(() => {
      recordFulfillmentStep(
        transform({ plan }, ({ plan }) => ({
          shipment_id: plan.current!.id,
          fulfillment_id: plan.unrecorded_fulfillment_id!,
        }))
      ).config({ name: "record-unrecorded-fulfillment", continueOnPermanentFailure: true })
    })

    releaseLockStep({ key }).config({ continueOnPermanentFailure: true })
    return new WorkflowResponse(transform({ shipment }, ({ shipment }) => ({ id: shipment.id })))
  }
)
