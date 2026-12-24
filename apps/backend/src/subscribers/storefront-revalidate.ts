import { CACHE_TAGS } from "@artisankatha/shared"
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import {
  InventoryItemWorkflowEvents,
  InventoryLevelWorkflowEvents,
  PriceListWorkflowEvents,
  ProductCategoryWorkflowEvents,
  ProductCollectionWorkflowEvents,
  ProductOptionValueWorkflowEvents,
  ProductOptionWorkflowEvents,
  ProductTypeWorkflowEvents,
  ProductVariantWorkflowEvents,
  ProductWorkflowEvents,
  RegionWorkflowEvents,
} from "@medusajs/framework/utils"

import { refreshCatalogue } from "../modules/catalog/load"

// The storefront's cache follows Medusa's own events (ADR 0051). A change to anything the
// catalogue's reads show drops `catalog`. A change to the store or its region drops `settings`,
// which holds the region's id. Checked in Medusa 2.22.7:
//
// - Admin's routes run workflows that emit these events, named by Medusa's own constants. A price
//   changes in the bulk price editor, which emits product-variant.updated. Adding pieces from a
//   collection's page, a category's page or a sales channel emits product.updated.
// - A sale is a price list, whose workflows emit events of their own since Medusa 2.21.3. One that starts
//   or ends by its own date emits none: no workflow runs then.
// - A change to the store emits no workflow event, so the store module's own event stands in:
//   store.store.updated, with no constant to import.
//
// The backend's own copy of the pieces the catalogue route reads follows the same events, both
// tags, since a card holds the region's prices (ADR 0110). It is forgotten before the storefront
// is told, so the storefront's next read never finds the copy it was told is old.
//
// Both helpers warn and never throw, so a storefront or a Redis that is down never makes Medusa
// retry.

const SETTINGS_EVENTS = ["store.store.updated", ...Object.values(RegionWorkflowEvents)]

const CATALOG_EVENTS = [
  ProductWorkflowEvents,
  ProductVariantWorkflowEvents,
  ProductOptionWorkflowEvents,
  ProductOptionValueWorkflowEvents,
  ProductTypeWorkflowEvents,
  ProductCategoryWorkflowEvents,
  ProductCollectionWorkflowEvents,
  InventoryItemWorkflowEvents,
  InventoryLevelWorkflowEvents,
  PriceListWorkflowEvents,
].flatMap((events) => Object.values(events))

export default async function storefrontRevalidate({ event, container }: SubscriberArgs) {
  const tag = SETTINGS_EVENTS.includes(event.name) ? CACHE_TAGS.settings : CACHE_TAGS.catalog
  await refreshCatalogue(container, [tag])
}

export const config: SubscriberConfig = { event: [...CATALOG_EVENTS, ...SETTINGS_EVENTS] }
