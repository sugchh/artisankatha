import { SHIPMENT_STAGES } from "@artisankatha/shared"
import { model } from "@medusajs/framework/utils"

// One dispatch of an order through Shiprocket (ADR 0141), holding only what a shipment needs until
// Medusa's fulfilment exists. Each step of `prepareShipmentWorkflow` stores its id here and is
// skipped on resume, so a resume never creates a second courier order or assigns a second AWB. Once
// the fulfilment exists it is the one home of the AWB, the tracking link, the label and the shipped
// and delivered dates, and every reader reads them there. An order normally has one row. A shipment
// created again after its fulfilment was cancelled is a new row whose reference ends in -2, because
// Shiprocket makes one order for an id, ever. The unique reference is the backstop against two rows
// for one attempt, and the unique AWB is how the courier's scans find their shipment (ADR 0143),
// or Shiprocket's order when another courier took the parcel (ADR 0207).
const Shipment = model
  .define(
    { name: "Shipment", tableName: "shipment" },
    {
      id: model.id({ prefix: "shp" }).primaryKey(),
      order_id: model.text(),
      /** Null until `createOrderFulfillmentWorkflow` has run. */
      fulfillment_id: model.text().nullable(),
      /** "AK-1042", "AK-1042-2": the order id Shiprocket is sent. */
      sr_order_ref: model.text(),
      sr_order_id: model.text().nullable(),
      sr_shipment_id: model.text().nullable(),
      awb: model.text().nullable(),
      /** The AWBs that the parcel had before another courier took it, whose scans change nothing (ADR 0207). */
      earlier_awbs: model.array().nullable(),
      label_url: model.text().nullable(),
      tracking_url: model.text().nullable(),
      ewaybill_no: model.text().nullable(),
      /** The address that the shipment was opened for, as `addressKey` writes it (ADR 0192). */
      address_key: model.text().nullable(),
      stage: model.enum([...SHIPMENT_STAGES]).default("draft"),
      last_status_label: model.text().nullable(),
      last_status_at: model.dateTime().nullable(),
      /** When the courier first said that the parcel comes back (ADR 0206). A later scan replaces the label. */
      returning_at: model.dateTime().nullable(),
      /** The courier's scans that the store couldn't take yet, which the follow-up job takes (ADR 0192). */
      scans_waiting: model.json().nullable(),
      /** The step that failed and what Shiprocket said, cleared when a step passes. */
      last_error: model.text().nullable(),
    }
  )
  .indexes([
    { on: ["order_id"] },
    { on: ["sr_order_ref"], unique: true },
    { on: ["awb"], unique: true, where: "awb IS NOT NULL" },
  ])

export default Shipment
