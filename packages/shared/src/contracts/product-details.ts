import { z } from "zod"

import { productDetailsFor, type ProductDetails } from "../catalogue/details"
import type { Readiness } from "../catalogue/publishable"
import type { SkuSuggestion } from "../catalogue/sku"
import { BUILT_IN_VALUES, type ListingValues, type OwnValue } from "../catalogue/values"

// The facts route (ADR 0111): what Admin's facts form posts to POST /admin/products/:id/details,
// and what that route and GET /admin/products/:id/details answer. The facts are the shared
// productDetailsFor, the one schema of product_details, made for the values the store has (ADR
// 0122). The backend checks the body with this schema and types its answer with the DTO. A saved
// fact is the owner's word, so nothing here says where a fact came from (ADR 0112). Each answer
// carries the piece's readiness with the SKUs it suggests (ADR 0114), so the form's panel never asks
// twice.

/** A SKU the operator set for one of the piece's own variants, trimmed. */
const VariantSku = z.object({
  id: z.string().min(1),
  sku: z.string().trim().min(1).max(64),
})

/** A save's body, for the values the store's facts may hold. */
export const productDetailsBodyFor = (values: ListingValues) =>
  z.object({
    details: productDetailsFor(values),
    /** Only the variants whose SKU the operator is setting. Empty leaves every SKU as it is. */
    variants: z.array(VariantSku).default([]),
  })

/** A save's body while the store has no value of its own. */
export const ProductDetailsBody = productDetailsBodyFor(BUILT_IN_VALUES)

/** What the form sends. */
export type ProductDetailsBodyInput = z.input<typeof ProductDetailsBody>
/** What the route reads, defaults filled. */
export type ProductDetailsBodyOutput = z.output<typeof ProductDetailsBody>

/** One piece's readiness, with a SKU for each variant that needs one. */
export type ProductReadiness = Readiness & Readonly<{ sku_suggestions: readonly SkuSuggestion[] }>

/** One of the piece's variants, whose SKU field the form fills. */
export type ProductDetailsVariantDTO = Readonly<{ id: string; title: string; sku: string | null }>

/** One of the piece's photographs, whose note the form fills. */
export type ProductDetailsImageDTO = Readonly<{ id: string; url: string }>

export type ProductDetailsDTO = Readonly<{
  product_id: string
  variants: readonly ProductDetailsVariantDTO[]
  /** In Admin's order. */
  images: readonly ProductDetailsImageDTO[]
  /**
   * The saved facts. Null before the first save, and while the saved row no longer reads, when
   * the readiness names each problem.
   */
  details: ProductDetails | null
  /** The values of the store's own, which the form offers beside the built-in ones. */
  own_values: readonly OwnValue[]
  readiness: ProductReadiness
}>
