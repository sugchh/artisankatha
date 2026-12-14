import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

export type SeedInventoryLevelsStepInput = {
  /** The new piece's variants with their inventory items, as Query read them back. */
  variants: {
    title: string | null
    inventory_items?: ({ inventory_item_id: string } | null)[] | null
  }[]
  location_id: string
  /** Each variant's stock, by the variant's title. */
  quantities: Record<string, number>
}

// One stock level for each variant's inventory item at the warehouse, with the stock the record
// gives the variant's title. A variant the record gives no stock refuses the piece, so the workflow
// undoes every step before it. The check is a step's, since a workflow's transform may not throw.
export const seedInventoryLevelsStep = createStep(
  "seed-inventory-levels",
  async ({ variants, location_id, quantities }: SeedInventoryLevelsStepInput) => {
    const inventory_levels = variants.flatMap((variant) => {
      const stocked_quantity = variant.title === null ? undefined : quantities[variant.title]
      if (stocked_quantity === undefined) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `The variant ${variant.title} has no stocked quantity in the seed record`
        )
      }
      return (variant.inventory_items ?? []).flatMap((item) =>
        item ? [{ inventory_item_id: item.inventory_item_id, location_id, stocked_quantity }] : []
      )
    })
    return new StepResponse({ inventory_levels })
  }
)
