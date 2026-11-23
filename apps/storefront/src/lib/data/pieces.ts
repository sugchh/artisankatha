import { connection } from "next/server"

import { medusa } from "@/lib/medusa/sdk"
import { isHandle, toPiece, toPieceDetail, type Piece, type PieceDetail } from "@/lib/piece"

/** The id of the store's one region. It sets the currency of every price. */
export async function regionId(): Promise<string> {
  const { regions } = await medusa().store.region.list({ fields: "id" })
  const region = regions[0]
  if (!region) {
    throw new Error("The backend has no region. Run setup-store.ts in apps/backend.")
  }
  return region.id
}

/** The newest pieces in the stall, `limit` at most, read from Medusa for each request. */
export async function listPieces(limit: number): Promise<Piece[]> {
  await connection()
  const { products } = await medusa().store.product.list({
    region_id: await regionId(),
    fields: "handle,title,images.url,*variants.calculated_price",
    order: "-created_at",
    limit,
  })
  return products.map(toPiece).filter((piece) => piece !== null)
}

/** One piece by its handle, or null when the stall has no such piece. */
export async function readPiece(handle: string): Promise<PieceDetail | null> {
  if (!isHandle(handle)) return null
  await connection()
  const { products } = await medusa().store.product.list({
    handle,
    region_id: await regionId(),
    fields: "handle,title,description,images.url,*variants.calculated_price",
    limit: 1,
  })
  const product = products[0]
  return product ? toPieceDetail(product) : null
}
