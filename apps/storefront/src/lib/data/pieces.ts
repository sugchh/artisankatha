import { CACHE_TAGS } from "@artisankatha/shared"
import { cacheLife, cacheTag } from "next/cache"
import { connection } from "next/server"
import { z } from "zod"

import { readStore, storePath } from "@/lib/medusa/request"
import {
  isHandle,
  StoreProduct,
  toPiece,
  toPieceDetail,
  type Piece,
  type PieceDetail,
} from "@/lib/piece"

// Every read here is kept in Next.js's cache for an hour, one entry for each argument, and shared
// by every shopper (ADR 0050). POST /api/revalidate drops an entry sooner by its tag. A read takes
// no cookie and no token, so no shopper's data can reach an entry.

/** What the Store API's region list answers, as far as the store reads it. */
const RegionList = z.object({ regions: z.array(z.object({ id: z.string() })) })

/** What the Store API's product list answers, as far as the store reads it. */
const ProductList = z.object({ products: z.array(StoreProduct) })

/** The id of the store's one region. It sets the currency of every price. */
export async function regionId(): Promise<string> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.settings)
  const { regions } = await readStore(RegionList, storePath`/store/regions`, { fields: "id" })
  const region = regions[0]
  if (!region) {
    throw new Error("The backend has no region. Run setup-store.ts in apps/backend.")
  }
  return region.id
}

/**
 * The newest pieces in the stall, `limit` at most. It waits for a request first, so `next build`
 * never asks Medusa, then takes the cached read.
 */
export async function listPieces(limit: number): Promise<Piece[]> {
  await connection()
  return newestPieces(limit)
}

async function newestPieces(limit: number): Promise<Piece[]> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.catalog)
  const { products } = await readStore(ProductList, storePath`/store/products`, {
    region_id: await regionId(),
    fields: "handle,title,images.url,images.rank,*variants.calculated_price",
    order: "-created_at",
    limit,
  })
  return products.map(toPiece).filter((piece) => piece !== null)
}

/**
 * One piece by its handle, or null when the stall has no such piece. A handle of the wrong shape
 * costs no read. A piece's page asks twice, for its title and for itself, and both take the one
 * entry: a cold page reads Medusa once.
 */
export async function readPiece(handle: string): Promise<PieceDetail | null> {
  if (!isHandle(handle)) return null
  await connection()
  return pieceByHandle(handle)
}

async function pieceByHandle(handle: string): Promise<PieceDetail | null> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.catalog)
  const { products } = await readStore(ProductList, storePath`/store/products`, {
    handle,
    region_id: await regionId(),
    fields: "handle,title,description,images.url,images.rank,*variants.calculated_price",
    limit: 1,
  })
  const product = products[0]
  return product ? toPieceDetail(product) : null
}
