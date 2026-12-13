import { MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { Refusal } from "../../../lib/errors"

type VariantSku = { id: string; sku: string }
type PreviousSkus = { id: string; sku: string | null }[]

// Medusa's product module answers a SKU that breaks its unique index with this INVALID_DATA error,
// worded from the table and the key (checked on 2.23.1). The step turns this one error into the
// shared sku_taken refusal, and lets every other error through as it is.
const SKU_CLASH = /^Product variant with sku: .+, already exists\.$/

function isSkuClash(error: unknown): boolean {
  return (
    MedusaError.isMedusaError(error) &&
    error.type === MedusaError.Types.INVALID_DATA &&
    SKU_CLASH.test(error.message)
  )
}

// Writes the SKUs the operator set on the piece's own variants, in one call of the product module.
// No SKU is looked up first: the unique index is the one rule, so two saves at once can't both take
// a SKU. Medusa's updateProductVariantsStep would write the same SKUs, but it can't turn the
// refusal into the shared code. A save that names no variant writes nothing. The step's undo puts
// the previous SKUs back.
export const writeVariantSkusStep = createStep(
  "write-variant-skus",
  async (
    { product_id, variants = [] }: { product_id: string; variants?: VariantSku[] },
    { container }
  ) => {
    if (variants.length === 0) return new StepResponse<void, PreviousSkus>(undefined, [])
    const products = container.resolve(Modules.PRODUCT)
    const previous = await products.listProductVariants(
      { id: variants.map((variant) => variant.id), product_id },
      { select: ["id", "sku"] }
    )
    const own = new Set(previous.map((variant) => variant.id))
    const foreign = variants.find((variant) => !own.has(variant.id))
    if (foreign) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Variant ${foreign.id} is not a variant of product ${product_id}`
      )
    }
    try {
      await products.upsertProductVariants(variants)
    } catch (error) {
      throw isSkuClash(error) ? new Refusal("sku_taken") : error
    }
    return new StepResponse<void, PreviousSkus>(undefined, previous)
  },
  async (previous, { container }) => {
    if (!previous?.length) return
    await container.resolve(Modules.PRODUCT).upsertProductVariants(previous)
  }
)
