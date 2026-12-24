import { createStep } from "@medusajs/framework/workflows-sdk"

import { printableInvoice, type TaxDocumentRow } from "../../../modules/invoicing/document"
import type { ShipmentRow } from "../../../modules/logistics/service"
import {
  anothersOrder,
  courierOrderOf,
  isThisBooking,
  type Parcel,
} from "../../../modules/logistics/shipping"
import { ShiprocketError, shiprocketClient } from "../../../modules/shiprocket/client"
import { ReferenceTaken, advanceShipment, type CourierStepResult } from "./courier-step"
import type { ShipmentPlan } from "./read-shipment-plan"

export type CreateCourierOrderInput = {
  shipment: ShipmentRow
  plan: ShipmentPlan
  invoice: TaxDocumentRow
  parcel: Parcel
}

// Shiprocket's adhoc order (ADR 0141), built from the issued invoice, so it carries the invoice's
// number and exactly the lines and delivery it charged, with the e-way bill number the row holds, and
// the order's own id as its comment.
//
// Shiprocket makes one order for a reference, ever. Asked for a second it says neither yes nor no: it
// answers with the order it has, as it is, and a cancelled one too
// (https://apidocs.shiprocket.in/api/v1/ops/createOrder.md). So the step looks first. An order there
// that is this booking, whose answer was lost, is taken. Any other is never taken, whoever's it is and
// whether or not it was cancelled, and the next press books under the next reference (ADR 0192). An
// order that comes in between the look and the booking shows in the answer, when it has an AWB or isn't
// new, and is looked at the same way. So is one that Shiprocket refuses for, if it ever does.
export const createCourierOrderStep = createStep(
  "create-courier-order",
  async ({ shipment, plan, invoice, parcel }: CreateCourierOrderInput, { container }) => {
    const courier = shiprocketClient()
    const orderOf = (row: ShipmentRow) => {
      const { number, lines, shipping } = printableInvoice(invoice)
      return {
        ...courierOrderOf({
          reference: row.sr_order_ref,
          placed_at: plan.placed_at,
          email: plan.email,
          address: plan.address,
          payment_method: plan.payment_method,
          invoice: { number, lines, shipping },
          parcel,
          ewaybill_no: row.ewaybill_no,
        }),
        comment: plan.order_id,
      }
    }
    const booked = (orderId: string, shipmentId: string): CourierStepResult => ({
      ...{ sr_order_id: orderId, sr_shipment_id: shipmentId, stage: "order_created" },
    })
    /** This booking, when Shiprocket has it under the row's reference already, or null when it has none. */
    const lookFirst = async (row: ShipmentRow): Promise<CourierStepResult | null> => {
      const there = await courier.ordersUnder(row.sr_order_ref)
      const live = there.filter(({ cancelled }) => !cancelled)
      const own = live.find((one) => one.shipmentId && isThisBooking(one, orderOf(row)))
      if (own) return booked(own.orderId, own.shipmentId!)
      const [other] = [...live, ...there]
      if (!other) return null
      throw new ReferenceTaken(anothersOrder(other, row.sr_order_ref, plan.next_reference))
    }
    return advanceShipment(container, courier, shipment, {
      name: "Creating the Shiprocket order",
      done: (row) => row.sr_order_id !== null,
      call: async (_, row) => {
        const before = await lookFirst(row)
        if (before) return before
        const made = await courier.createOrder(orderOf(row))
        if (!made.existed) return booked(made.orderId, made.shipmentId)
        const after = await lookFirst(row)
        if (after) return after
        throw new ShiprocketError(
          "refused",
          `Shiprocket answered with an order that it had already under ${row.sr_order_ref}, and doesn't list it`
        )
      },
      recover: (found, row) =>
        isThisBooking(found, orderOf(row)) ? booked(found.orderId, found.shipmentId) : null,
      another: (found, row) => anothersOrder(found, row.sr_order_ref, plan.next_reference),
    })
  }
)
