import { needsEwayBill } from "@artisankatha/shared"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import type { TaxDocumentRow } from "../../../modules/invoicing/document"
import type { ShipmentRow } from "../../../modules/logistics/service"
import { consignmentPaise } from "../../../modules/logistics/shipping"
import type { ShipmentPlan } from "./read-shipment-plan"

export type DecideBookingInput = {
  plan: ShipmentPlan
  invoice: TaxDocumentRow
  shipment: ShipmentRow
}

// Whether this press books the courier (ADR 0141): not once the shipment is done, and not while a
// consignment of ₹50,000 or more, read off the issued invoice's total, waits for the e-way bill
// number made from that invoice. The stop is an answer, not a refusal: the press ends with the
// invoice issued and the row a `draft`.
export const decideBookingStep = createStep(
  "decide-booking",
  async ({ plan, invoice, shipment }: DecideBookingInput) =>
    new StepResponse(
      !plan.shipped &&
        !(needsEwayBill(consignmentPaise(invoice, plan.total_paise)) && !shipment.ewaybill_no)
    )
)
