import { createStep } from "@medusajs/framework/workflows-sdk"

import { printableInvoice, type TaxDocumentRow } from "../../../modules/invoicing/document"
import type { ShipmentRow } from "../../../modules/logistics/service"
import {
  addressKey,
  anothersOrder,
  courierOrderOf,
  isThisBooking,
  type Parcel,
} from "../../../modules/logistics/shipping"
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
// Refused because Shiprocket already has an order under the reference, the step takes that order when it
// is this booking, whose answer was lost, and never when it is another's (ADR 0171).
export const createCourierOrderStep = createStep(
  "create-courier-order",
  async ({ shipment, plan, invoice, parcel }: CreateCourierOrderInput, { container }) => {
    const orderOf = (row: ShipmentRow) => {
      const { number, lines, shipping } = printableInvoice(invoice)
      return courierOrderOf({
        reference: row.sr_order_ref,
        placed_at: plan.placed_at,
        email: plan.email,
        address: plan.address,
        payment_method: plan.payment_method,
        invoice: { number, lines, shipping },
        parcel,
        ewaybill_no: row.ewaybill_no,
      })
    }
    const address_key = addressKey(plan.address)
    return advanceShipment(container, shiprocketClient(), shipment, {
      name: "Creating the Shiprocket order",
      done: (row) => row.sr_order_id !== null,
      call: async (courier, row) => {
        const { orderId, shipmentId } = await courier.createOrder(orderOf(row))
        return {
          ...{ sr_order_id: orderId, sr_shipment_id: shipmentId, address_key },
          stage: "order_created",
        }
      },
      recover: (found, row) =>
        isThisBooking(found, orderOf(row))
          ? {
              ...{ sr_order_id: found.orderId, sr_shipment_id: found.shipmentId, address_key },
              stage: "order_created",
            }
          : null,
      another: (found, row) => anothersOrder(found, row.sr_order_ref, plan.next_reference),
    })
  }
)
