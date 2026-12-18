import { BUSINESS, toRupees } from "@artisankatha/shared"
import { Modules } from "@medusajs/framework/utils"
import { createWorkflow, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  createFulfillmentSets,
  createRemoteLinkStep,
  createShippingOptionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { SHIPROCKET_PROVIDER_ID, STANDARD_DELIVERY } from "../modules/shiprocket"

/** Where the parcels leave from, and the shipping profile that the pieces have. */
type Input = { stock_location_id: string; shipping_profile_id: string }

// Where the parcels go: anywhere in India.
const INDIA = {
  name: "India delivery",
  type: "shipping",
  service_zones: [{ name: "India", geo_zones: [{ type: "country" as const, country_code: "in" }] }],
}

// The business record's fee, and nothing for a bag whose pieces come to its free sum, in the rupees
// that Medusa keeps. The policies' words read the same record (ADR 0125).
const { flat_fee_paise, free_threshold_paise } = BUSINESS.shipping
const FREE_FROM = {
  attribute: "item_total",
  operator: "gte" as const,
  value: toRupees(free_threshold_paise),
}
const PRICES = [
  { currency_code: "inr", amount: toRupees(flat_fee_paise) },
  { currency_code: "inr", amount: 0, rules: [FREE_FROM] },
]

/**
 * What Standard delivery is on Shiprocket (ADR 0141): the provider and its option, which a store
 * set up before Shiprocket gets in place of Medusa's manual provider.
 */
export const STANDARD_ON_SHIPROCKET = {
  provider_id: SHIPROCKET_PROVIDER_ID,
  data: { id: STANDARD_DELIVERY.id },
}

/**
 * Standard delivery from a service zone, for a shipping profile: Shiprocket's option, Medusa's two
 * prices (ADR 0007), and the two rules the Store API lists an option by.
 */
export function standardDelivery(serviceZoneId: string, shippingProfileId: string) {
  return {
    name: STANDARD_DELIVERY.name,
    type: { label: STANDARD_DELIVERY.name, code: STANDARD_DELIVERY.id },
    service_zone_id: serviceZoneId,
    shipping_profile_id: shippingProfileId,
    ...STANDARD_ON_SHIPROCKET,
    price_type: "flat" as const,
    prices: PRICES,
    rules: [
      { attribute: "enabled_in_store", operator: "eq" as const, value: "true" },
      { attribute: "is_return", operator: "eq" as const, value: "false" },
    ],
  }
}

/**
 * Lets the store deliver in India through Shiprocket: the zone, the warehouse's link to the
 * provider, which Medusa asks of an option's provider, and Standard delivery. When a step fails,
 * Medusa undoes the steps before it.
 */
export const setUpDeliveryWorkflow = createWorkflow("set-up-delivery", function (input: Input) {
  const sets = createFulfillmentSets([INDIA])

  createRemoteLinkStep(
    transform({ input, sets }, ({ input, sets: [set] }) => {
      const from = { [Modules.STOCK_LOCATION]: { stock_location_id: input.stock_location_id } }
      return [
        { ...from, [Modules.FULFILLMENT]: { fulfillment_set_id: set.id } },
        { ...from, [Modules.FULFILLMENT]: { fulfillment_provider_id: SHIPROCKET_PROVIDER_ID } },
      ]
    })
  )

  const options = createShippingOptionsWorkflow.runAsStep({
    input: transform({ input, sets }, ({ input, sets: [set] }) => [
      standardDelivery(set.service_zones[0].id, input.shipping_profile_id),
    ]),
  })
  return new WorkflowResponse(options)
})
