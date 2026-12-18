import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { LOGISTICS_MODULE } from "../../../modules/logistics"
import type LogisticsModuleService from "../../../modules/logistics/service"

export type RecordFulfillmentInput = { shipment_id: string; fulfillment_id: string }

// The shipment's last write (ADR 0141): the fulfilment Medusa created with the kept AWB and label,
// which is their one home from now on.
export const recordFulfillmentStep = createStep(
  "record-fulfillment",
  async ({ shipment_id, fulfillment_id }: RecordFulfillmentInput, { container }) =>
    new StepResponse(
      await container
        .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
        .updateShipments({ id: shipment_id, fulfillment_id })
    )
)
