import { savedFacts, skuPrefixOf, type ProductDetailsDTO } from "@artisankatha/shared"
import type { RemoteQueryFunction } from "@medusajs/framework/types"

import { loadPieces } from "./load"
import { suggestVariantSkus } from "./sku"

// One piece's facts and readiness, for Admin's facts form (ADR 0114): the same gate the catalogue
// applies on every read, run for the form on every read and save of GET and POST
// /admin/products/:id/details, with a SKU suggested for each variant that needs one. A published
// piece that fails reads "Published but hidden from the store" with its blockers. A saved row the
// schema no longer accepts answers no facts, and its readiness names each problem. The piece's
// variants and photographs travel with it, so the form needs no second read.

type Query = Omit<RemoteQueryFunction, symbol>

/** The piece's facts, variants, photographs and readiness, or undefined for an unknown id. */
export async function readProductDetails(
  query: Query,
  productId: string
): Promise<ProductDetailsDTO | undefined> {
  const [piece] = await loadPieces(query, [productId])
  if (!piece) return undefined
  const prefix = skuPrefixOf(piece.input)
  const sku_suggestions = prefix
    ? await suggestVariantSkus(query, prefix, piece.input.product.variants)
    : []
  return {
    product_id: productId,
    variants: piece.row.variants.map(({ id, title, sku }) => ({
      id,
      title: title ?? "",
      sku: sku ?? null,
    })),
    // In Admin's order, the order its Media section shows them in.
    images: (piece.row.images ?? [])
      .flatMap((image) => (image ? [image] : []))
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
      .map(({ id, url }) => ({ id, url })),
    details: savedFacts(piece.input.details),
    readiness: { ...piece.readiness, sku_suggestions },
  }
}
