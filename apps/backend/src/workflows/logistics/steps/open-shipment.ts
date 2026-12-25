import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import { addressKey } from "../../../modules/logistics/shipping"
import type { ShipmentPlan } from "./read-shipment-plan"

export type OpenShipmentInput = { plan: ShipmentPlan; ewaybill_no: string | null }

// The shipment row that the steps after the invoice record their ids on (ADR 0141): the one the
// press resumes, with the e-way bill number the operator has now entered, or a new `draft` under the
// plan's reference. The number is kept only until the courier order exists, which already carries
// it. It is of the invoice it was made from: a press that replaces the invoice leaves out the number
// typed for the one before, and stops for a new one, while a shipment booked anew on the same invoice
// takes it over (ADR 0192). The row keeps the address too, from before Shiprocket is told of it: a booking
// whose answer was lost went to the address of then. Not compensated: the row is what a resume reads.
export const openShipmentStep = createStep(
  "open-shipment",
  async ({ plan, ewaybill_no }: OpenShipmentInput, { container }) => {
    const logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    const { current, over } = plan
    if (!current) {
      const created = await logistics.createShipments({
        order_id: plan.order_id,
        sr_order_ref: plan.reference,
        address_key: addressKey(plan.address),
        ewaybill_no: plan.outgrown_invoice_id ? null : (ewaybill_no ?? over?.ewaybill_no ?? null),
      })
      return new StepResponse(created)
    }
    if (ewaybill_no && !current.sr_order_id && current.ewaybill_no !== ewaybill_no) {
      return new StepResponse(await logistics.updateShipments({ id: current.id, ewaybill_no }))
    }
    return new StepResponse(current)
  }
)
