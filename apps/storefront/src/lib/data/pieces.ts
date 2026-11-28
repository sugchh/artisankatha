import { connection } from "next/server"
import { cache } from "react"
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

/** What the Store API's region list answers, as far as the store reads it. */
const RegionList = z.object({ regions: z.array(z.object({ id: z.string() })) })

/** What the Store API's product list answers, as far as the store reads it. */
const ProductList = z.object({ products: z.array(StoreProduct) })

/** The id of the store's one region. It sets the currency of every price. */
export async function regionId(): Promise<string> {
  const { regions } = await readStore(RegionList, storePath`/store/regions`, { fields: "id" })
  const region = regions[0]
  if (!region) {
    throw new Error("The backend has no region. Run setup-store.ts in apps/backend.")
  }
  return region.id
}

/** The newest pieces in the stall, `limit` at most, read from Medusa for each request. */
export async function listPieces(limit: number): Promise<Piece[]> {
  await connection()
  const { products } = await readStore(ProductList, storePath`/store/products`, {
    region_id: await regionId(),
    fields: "handle,title,images.url,*variants.calculated_price",
    order: "-created_at",
    limit,
  })
  return products.map(toPiece).filter((piece) => piece !== null)
}

/**
 * One piece by its handle, or null when the stall has no such piece. A piece's page asks twice, for
 * its title and for itself. The deadline's signal stops Next.js from sharing the two fetches, so
 * React's cache shares the read within one request.
 */
export const readPiece = cache(async (handle: string): Promise<PieceDetail | null> => {
  if (!isHandle(handle)) return null
  await connection()
  const { products } = await readStore(ProductList, storePath`/store/products`, {
    handle,
    region_id: await regionId(),
    fields: "handle,title,description,images.url,*variants.calculated_price",
    limit: 1,
  })
  const product = products[0]
  return product ? toPieceDetail(product) : null
})
