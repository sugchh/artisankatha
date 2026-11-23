import { connection } from "next/server"

import { medusa } from "@/lib/medusa/sdk"
import { toPiece, type Piece } from "@/lib/piece"

/** The newest pieces in the stall, read from Medusa for each request. */
export async function listPieces(limit: number): Promise<Piece[]> {
  await connection()
  const { regions } = await medusa().store.region.list({ fields: "id" })
  const region = regions[0]
  if (!region) {
    throw new Error("The backend has no region. Run setup-store.ts in apps/backend.")
  }
  const { products } = await medusa().store.product.list({
    region_id: region.id,
    fields: "handle,title,images.url,*variants.calculated_price",
    order: "-created_at",
    limit,
  })
  return products.map(toPiece).filter((piece) => piece !== null)
}
