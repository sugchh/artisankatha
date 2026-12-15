import {
  OwnValueV1,
  isOwnValue,
  listingValues,
  type ListingValues,
  type OwnValue,
  type OwnValueId,
} from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { InferTypeOf } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import type { Query } from "../../lib/warehouse"
import type ListingValue from "./models/listing-value"
import type ProductDetails from "./models/product-details"

// The values the store's facts may hold (ADR 0122): the built-in ones, and the store's own from
// listing_value. Read once for each load of the catalogue, each read of a piece's facts and each
// save.

type ValueRow = InferTypeOf<typeof ListingValue>

/** A row as the shared rules read it: its id is the key a saved fact holds. */
export const ownValueOf = ({ id, ...row }: ValueRow): OwnValue =>
  OwnValueV1.parse({ ...row, key: id })

/**
 * The store's own values, in the order the operator added them. A row the shared rules no longer
 * take is left out and named in the log, so it hides the pieces that have it and no others.
 */
export async function readOwnValues(query: Query): Promise<OwnValue[]> {
  const { data } = await query.graph({
    entity: "listing_value",
    fields: ["*"],
    pagination: { order: { created_at: "ASC", id: "ASC" } },
  })
  return (data as ValueRow[]).flatMap(({ id, ...row }) => {
    const { data: value } = OwnValueV1.safeParse({ ...row, key: id })
    if (!value) logger.warn(`listing_value ${id} no longer reads, so it is left out`)
    return value ? [value] : []
  })
}

/** Every value the store's facts may hold. */
export const readListingValues = async (query: Query): Promise<ListingValues> =>
  listingValues(await readOwnValues(query))

/** One of the store's own values and the others, or a 404 for a key it doesn't have. */
export async function findOwnValue(
  query: Query,
  key: string
): Promise<{ value: OwnValue; others: OwnValue[] }> {
  const own = await readOwnValues(query)
  const value = own.find((candidate) => candidate.key === key)
  if (!value) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Listing value ${key} was not found`)
  }
  return { value, others: own.filter((candidate) => candidate !== value) }
}

type KeyedFacts = Pick<
  InferTypeOf<typeof ProductDetails>,
  "stock_nature" | "making_method" | "materials" | "specs"
>

/** How many pieces have each of the store's own values, drafts among them. One no piece has is absent. */
export async function countPieces(query: Query): Promise<ReadonlyMap<OwnValueId, number>> {
  const { data } = await query.graph({
    entity: "product_details",
    fields: ["stock_nature", "making_method", "materials", "specs"],
  })
  // Medusa's generated types call a JSON column a record of anything.
  const facts = data as unknown as KeyedFacts[]
  const counts = new Map<OwnValueId, number>()
  for (const { stock_nature, making_method, materials, specs } of facts) {
    const keys = [stock_nature, making_method, ...materials, ...specs.map((spec) => spec.key)]
    for (const key of new Set(keys)) {
      if (key !== null && isOwnValue(key)) counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  return counts
}
