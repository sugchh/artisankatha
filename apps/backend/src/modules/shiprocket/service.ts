import type { CreateFulfillmentResult, FulfillmentOption } from "@medusajs/framework/types"
import { AbstractFulfillmentProviderService, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { shiprocketClient, type ShiprocketShipments } from "./client"

// The Shiprocket fulfilment provider (ADR 0141), in the place of Medusa's manual one: one option,
// `standard`, whose prices are Medusa's own on the shipping option (ADR 0007), so the provider
// works out none. A fulfilment exists only once Create shipment has booked the courier
// (src/workflows/logistics): `createFulfillment` returns the booked shipment the workflow hands it
// in its additional data, and `cancelFulfillment` cancels Shiprocket's order. The provider runs in
// the fulfilment module's own container, which can't reach the logistics module, so it reads
// nothing of the store's: what it needs comes in the call. Returns stay in Shiprocket's panel.
export const STANDARD_DELIVERY = {
  id: "standard",
  name: "Standard delivery",
} as const satisfies FulfillmentOption

/** A shipment booked at Shiprocket, as the shipment row keeps it: what the fulfilment is made from. */
export type BookedShipment = Readonly<{
  sr_order_ref: string
  sr_order_id: string
  sr_shipment_id: string
  awb: string
  tracking_url: string
  label_url: string
}>

const BOOKED_FIELDS = [
  "sr_order_ref",
  "sr_order_id",
  "sr_shipment_id",
  "awb",
  "tracking_url",
  "label_url",
] as const satisfies readonly (keyof BookedShipment)[]

// The fulfilment's two addresses become links: the label in Admin, the tracking page on the shopper's
// order page. Each must be a web address, so no `javascript:` or `data:` link reaches either. The
// tracking page must also have a host name, as the order page reads it with `z.httpUrl()`. The label
// may be on an address such as 127.0.0.1, where the tests' fake Shiprocket keeps its labels.
const TrackingPage = z.httpUrl()
const LabelAddress = z.url({ protocol: /^https?$/ })

/** The booked shipment in a fulfilment's additional data, under `shipment`, with every field filled. */
function bookedShipmentOf(additionalData: Record<string, unknown> | undefined) {
  const shipment = additionalData?.["shipment"]
  if (typeof shipment !== "object" || shipment === null) return undefined
  const fields = shipment as Record<string, unknown>
  return BOOKED_FIELDS.every((field) => typeof fields[field] === "string" && fields[field] !== "")
    ? (fields as BookedShipment)
    : undefined
}

export default class ShiprocketProviderService extends AbstractFulfillmentProviderService {
  static identifier = "shiprocket"

  /** Shiprocket's client: the process's one. */
  protected courier(): Pick<ShiprocketShipments, "cancelOrder"> {
    return shiprocketClient()
  }

  async getFulfillmentOptions(): Promise<FulfillmentOption[]> {
    return [STANDARD_DELIVERY]
  }

  async validateOption(data: Record<string, unknown>): Promise<boolean> {
    return data.id === STANDARD_DELIVERY.id
  }

  async validateFulfillmentData(
    _optionData: Record<string, unknown>,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    return data
  }

  // Medusa prices the option from its own prices (ADR 0007). An option switched to a calculated
  // price in Admin is refused, since nothing here would work its price out.
  async canCalculate(): Promise<boolean> {
    return false
  }

  // The fulfilment of a shipment Create shipment booked: its Shiprocket ids and AWB as the
  // fulfilment's data, which a cancel reads, and its one label, with the AWB as the tracking number.
  // From here the fulfilment holds the AWB, the tracking link and the label. A fulfilment nothing
  // booked, such as one from Admin's own Create fulfillment, is refused: the courier comes first.
  async createFulfillment(
    data: Record<string, unknown>,
    _items: unknown[],
    _order: unknown,
    _fulfillment: unknown,
    additionalData?: Record<string, unknown>
  ): Promise<CreateFulfillmentResult> {
    const booked = bookedShipmentOf(additionalData)
    if (!booked) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "A Shiprocket fulfilment is created by Create shipment in the order's Order operations section, which books the courier first"
      )
    }
    if (
      !TrackingPage.safeParse(booked.tracking_url).success ||
      !LabelAddress.safeParse(booked.label_url).success
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The booked shipment's label or tracking page is not a web address"
      )
    }
    return {
      data: {
        ...data,
        sr_order_ref: booked.sr_order_ref,
        sr_order_id: booked.sr_order_id,
        sr_shipment_id: booked.sr_shipment_id,
        awb: booked.awb,
      },
      labels: [
        {
          tracking_number: booked.awb,
          tracking_url: booked.tracking_url,
          label_url: booked.label_url,
        },
      ],
    }
  }

  // The operator's cancel of the fulfilment in Admin cancels Shiprocket's order, and its shipment
  // and AWB with it.
  async cancelFulfillment(data: Record<string, unknown>): Promise<Record<string, never>> {
    const orderId = data["sr_order_id"]
    if (typeof orderId !== "string" || orderId === "") {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "This fulfilment names no Shiprocket order to cancel"
      )
    }
    await this.courier().cancelOrder(orderId)
    return {}
  }
}
