import { createStep } from "@medusajs/framework/workflows-sdk"

import { printableInvoice, type TaxDocumentRow } from "../../../modules/invoicing/document"
import type { ShipmentRow } from "../../../modules/logistics/service"
import { courierOrderOf, type Parcel } from "../../../modules/logistics/shipping"
import { shiprocketClient } from "../../../modules/shiprocket/client"
import { advanceShipment } from "./courier-step"
import type { ShipmentPlan } from "./read-shipment-plan"

export type CreateCourierOrderInput = {
  shipment: ShipmentRow
  plan: ShipmentPlan
  invoice: TaxDocumentRow
  parcel: Parcel
}

// Shiprocket's adhoc order (ADR 0141), built from the issued invoice, so it carries the invoice's
// number and exactly the lines and delivery it charged, with the e-way bill number the row holds.
// Refused because Shiprocket already has an order under the reference (an answer that was lost),
// the step takes that order.
export const createCourierOrderStep = createStep(
  "create-courier-order",
  async ({ shipment, plan, invoice, parcel }: CreateCourierOrderInput, { container }) =>
    advanceShipment(container, shiprocketClient(), shipment, {
      name: "Creating the Shiprocket order",
      done: (row) => row.sr_order_id !== null,
      call: async (courier, row) => {
        const printed = printableInvoice(invoice)
        const { orderId, shipmentId } = await courier.createOrder(
          courierOrderOf({
            reference: row.sr_order_ref,
            placed_at: plan.placed_at,
            email: plan.email,
            address: plan.address,
            payment_method: plan.payment_method,
            invoice: { number: printed.number, lines: printed.lines, shipping: printed.shipping },
            parcel,
            ewaybill_no: row.ewaybill_no,
          })
        )
        return { sr_order_id: orderId, sr_shipment_id: shipmentId, stage: "order_created" }
      },
      recover: (found) => ({
        sr_order_id: found.orderId,
        sr_shipment_id: found.shipmentId,
        stage: "order_created",
      }),
    })
)
