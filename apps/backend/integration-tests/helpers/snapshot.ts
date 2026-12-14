import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

// From the old repo: every record a script can touch, read through Query in id order, so two
// snapshots compare by deep equality and prove that a second run changed nothing.

type Entities = readonly (readonly [string, readonly string[]])[]

/** What setup-store makes, with the links between the records. */
const FOUNDATION = [
  ["store", ["*", "supported_currencies.*"]],
  ["sales_channel", ["*", "stock_locations.id"]],
  ["api_key", ["*", "sales_channels.id"]],
  ["region", ["*", "countries.iso_2", "payment_providers.id"]],
  ["price_preference", ["*"]],
  ["tax_region", ["*"]],
  [
    "stock_location",
    ["*", "address.*", "sales_channels.id", "fulfillment_sets.id", "fulfillment_providers.id"],
  ],
  ["shipping_profile", ["*"]],
  ["fulfillment_set", ["*", "service_zones.*", "service_zones.geo_zones.*"]],
  ["shipping_option", ["*", "prices.*", "rules.*"]],
  ["return_reason", ["*"]],
  // slice 76: the Admin roles, ["rbac_role", ["*", "parents.*"]] and ["rbac_role_policy", ["*"]]
] as const satisfies Entities

/** The catalogue the seed makes on top of it, with the links between the records. */
export const CATALOGUE = [
  [
    "product",
    [
      "*",
      "images.*",
      "options.*",
      "options.values.*",
      "variants.*",
      "variants.prices.*",
      "variants.options.*",
      "variants.inventory_items.*",
      "categories.id",
      "sales_channels.id",
      "tags.id",
    ],
  ],
  ["product_type", ["*"]],
  ["product_category", ["*"]],
  ["product_collection", ["*"]],
  ["product_details", ["*"]],
  ["inventory_item", ["*"]],
  ["inventory_level", ["*"]],
  // slice 72: the Blog's demo posts and their photographs, ["post", ["*"]] and ["post_photograph", ["*"]]
] as const satisfies Entities

export type Snapshot = Record<string, unknown[]>

const hasId = (value: unknown): value is { id: string } =>
  typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string"

// Query puts the records in id order, but not the lists inside a record, such as a store's
// currencies. So every list of records inside a row is put in id order too.
function inIdOrder(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(inIdOrder)
    return items.every(hasId) ? items.sort((a, b) => a.id.localeCompare(b.id)) : items
  }
  if (
    typeof value === "object" &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, inIdOrder(entry)]))
  }
  return value
}

/** Every record of these entities, each with its fields and links, in id order. */
export async function snapshot(
  container: MedusaContainer,
  entities: Entities = FOUNDATION
): Promise<Snapshot> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const entries = await Promise.all(
    entities.map(async ([entity, fields]) => {
      const { data } = await query.graph({
        entity,
        fields: [...fields],
        pagination: { order: { id: "ASC" } },
      })
      return [entity, data.map(inIdOrder)] as const
    })
  )
  return Object.fromEntries(entries)
}
