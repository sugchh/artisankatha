import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"
import type { ShipmentPlan } from "./read-shipment-plan"

export type OpenShipmentInput = { plan: ShipmentPlan; ewaybill_no: string | null }

// The shipment row that the steps after the invoice record their ids on (ADR 0141): the one the
// press resumes, with the e-way bill number the operator has now entered, or a new `draft` under the
// plan's reference. The number is kept only until the courier order exists, which already carries
// it. Not compensated: the row is what a resume reads.
export const openShipmentStep = createStep(
  "open-shipment",
  async ({ plan, ewaybill_no }: OpenShipmentInput, { container }) => {
    const logistics = container.resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    const current = plan.current
    if (!current) {
      const created = await logistics.createShipments({
        order_id: plan.order_id,
        sr_order_ref: plan.reference,
        ewaybill_no,
      })
      return new StepResponse(created)
    }
    if (ewaybill_no && !current.sr_order_id && current.ewaybill_no !== ewaybill_no) {
      return new StepResponse(await logistics.updateShipments({ id: current.id, ewaybill_no }))
    }
    return new StepResponse(current)
  }
)
