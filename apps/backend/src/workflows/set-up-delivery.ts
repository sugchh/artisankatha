import { Modules } from "@medusajs/framework/utils"
import { createWorkflow, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  createFulfillmentSets,
  createRemoteLinkStep,
  createShippingOptionsWorkflow,
  createStockLocationsWorkflow,
} from "@medusajs/medusa/core-flows"

/** The sales channel that sells the pieces, and the shipping profile that the pieces have. */
type Input = { sales_channel_id: string; shipping_profile_id: string }

// Medusa's own fulfilment provider. It books no courier: the operator sends the parcel.
const PROVIDER = "manual_manual"

// Where the parcels leave from. A made-up address: the Store API shows it to anyone who has the
// publishable key and a cart, and a real pickup address has no place in git.
const STUDIO = {
  name: "Studio (demo address)",
  address: {
    address_1: "Demo studio, not the pickup address",
    city: "Purulia",
    province: "in-wb",
    postal_code: "723155",
    country_code: "in",
  },
}

// Where the parcels go: anywhere in India.
const INDIA = {
  name: "India delivery",
  type: "shipping",
  service_zones: [{ name: "India", geo_zones: [{ type: "country" as const, country_code: "in" }] }],
}

// In rupees: ₹99, and nothing for a bag whose pieces come to ₹1,500 or more.
const FREE_FROM = { attribute: "item_total", operator: "gte" as const, value: 1500 }
const PRICES = [
  { currency_code: "inr", amount: 99 },
  { currency_code: "inr", amount: 0, rules: [FREE_FROM] },
]

/** Lets the store deliver in India. When a step fails, Medusa undoes the steps before it. */
export const setUpDeliveryWorkflow = createWorkflow("set-up-delivery", function (input: Input) {
  const locations = createStockLocationsWorkflow.runAsStep({ input: { locations: [STUDIO] } })
  const sets = createFulfillmentSets([INDIA])

  createRemoteLinkStep(
    transform({ input, locations, sets }, ({ input, locations: [studio], sets: [set] }) => {
      const from = { [Modules.STOCK_LOCATION]: { stock_location_id: studio.id } }
      return [
        { [Modules.SALES_CHANNEL]: { sales_channel_id: input.sales_channel_id }, ...from },
        { ...from, [Modules.FULFILLMENT]: { fulfillment_set_id: set.id } },
        { ...from, [Modules.FULFILLMENT]: { fulfillment_provider_id: PROVIDER } },
      ]
    })
  )

  const options = createShippingOptionsWorkflow.runAsStep({
    input: transform({ input, sets }, ({ input, sets: [set] }) => [
      {
        name: "Standard delivery",
        type: { label: "Standard delivery", code: "standard" },
        service_zone_id: set.service_zones[0].id,
        shipping_profile_id: input.shipping_profile_id,
        provider_id: PROVIDER,
        price_type: "flat" as const,
        prices: PRICES,
        rules: [
          { attribute: "enabled_in_store", operator: "eq" as const, value: "true" },
          { attribute: "is_return", operator: "eq" as const, value: "false" },
        ],
      },
    ]),
  })
  return new WorkflowResponse(options)
})
