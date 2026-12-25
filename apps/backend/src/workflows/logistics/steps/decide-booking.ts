import { needsEwayBill } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { collectedPaise, parcelRefusal } from "../../../lib/parcel-money"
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
// invoice issued and the row a `draft`. What the courier will collect is read off the same invoice, so
// the parcel's rule (lib/parcel-money.ts) is held to it once more, right before anything is booked: an
// edit or a refund can come while the press runs.
export const decideBookingStep = createStep(
  "decide-booking",
  async ({ plan, invoice, shipment }: DecideBookingInput) => {
    if (plan.shipped) return new StepResponse(false)
    const invoiced = consignmentPaise(invoice, plan.total_paise)
    const refusal = parcelRefusal({
      ...plan.money,
      collects_paise: collectedPaise(plan.payment_method, invoiced),
    })
    if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)
    return new StepResponse(!(needsEwayBill(invoiced) && !shipment.ewaybill_no))
  }
)
