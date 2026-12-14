import type { ProductDetails } from "@artisankatha/shared"
import { WorkflowResponse, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import {
  createInventoryLevelsWorkflow,
  createProductsWorkflow,
  uploadFilesWorkflow,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"

import type { SeedProductInput } from "../../seed/catalogue"
import { upsertProductDetailsWorkflow } from "../catalog/upsert-product-details"
import { keyImageNotesStep } from "./steps/key-image-notes"
import { seedInventoryLevelsStep } from "./steps/seed-inventory-levels"

// One new piece of the seed, all or nothing. Its photographs go to the file provider Medusa is
// set up with. The product is made with them in the gallery's order (rank 0 is photograph 1, the
// thumbnail), each variant gets its stock at the warehouse by its title, and its facts and SKUs
// are saved through the facts workflow, the path Admin's form takes, each photograph's note keyed
// by the image made for it. Medusa's own workflows run as its steps, so a failure anywhere undoes
// every step before it: no half-made piece is left for the next run to keep, and no upload is left
// that no piece shows.

export type ImportSeedPieceWorkflowInput = {
  /** The photographs in the gallery's order, as the file provider takes them. */
  files: { filename: string; mimeType: string; content: string; access: "public" }[]
  /** The product. The uploads give it its images and its thumbnail. */
  product: SeedProductInput
  location_id: string
  /** Each variant's stock, by the variant's title. */
  quantities: Record<string, number>
  /** Its facts, with one note for each photograph in the gallery's order. The image ids are set here. */
  details: ProductDetails
  /** Each variant's SKU, by the variant's title. A variant without one is left for the gate to name. */
  skus?: Record<string, string>
}

export const importSeedPieceWorkflow = createWorkflow(
  "import-seed-piece",
  function (input: ImportSeedPieceWorkflowInput) {
    const files = uploadFilesWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({ files: input.files })),
    })
    const products = createProductsWorkflow.runAsStep({
      input: transform({ input, files }, ({ input, files }) => ({
        products: [
          {
            ...input.product,
            images: files.map((file) => ({ url: file.url })),
            thumbnail: files[0]?.url,
          },
        ],
      })),
    })
    const productIds = transform({ products }, ({ products }) => products.map(({ id }) => id))
    const { data: rows } = useQueryGraphStep({
      entity: "product",
      fields: [
        "id",
        "images.id",
        "images.url",
        "variants.id",
        "variants.title",
        "variants.inventory_items.inventory_item_id",
      ],
      filters: { id: productIds },
    })
    const levels = seedInventoryLevelsStep(
      transform({ rows, input }, ({ rows, input }) => ({
        variants: rows.flatMap((row) => row.variants),
        location_id: input.location_id,
        quantities: input.quantities,
      }))
    )
    createInventoryLevelsWorkflow.runAsStep({ input: levels })
    const upsert = keyImageNotesStep(
      transform({ rows, files, input }, ({ rows, files, input }) => ({
        product: rows[0],
        urls: files.map((file) => file.url),
        details: input.details,
      }))
    )
    const save = transform({ upsert, rows, input }, ({ upsert, rows, input }) => ({
      ...upsert,
      variants: (rows[0]?.variants ?? []).flatMap(
        (variant: { id: string; title: string | null }) => {
          const sku = variant.title === null ? undefined : input.skus?.[variant.title]
          return sku ? [{ id: variant.id, sku }] : []
        }
      ),
    }))
    upsertProductDetailsWorkflow.runAsStep({ input: save })

    return new WorkflowResponse(
      transform({ upsert, files }, ({ upsert, files }) => ({
        product_id: upsert.product_id,
        uploaded: files.length,
      }))
    )
  }
)
