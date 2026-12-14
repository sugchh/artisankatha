import type { ProductDetails } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

export type KeyImageNotesStepInput = {
  /** The new piece with its images, as Query read it back. */
  product: { id: string; images: { id: string; url: string }[] } | undefined
  /** The uploaded photographs' addresses, in the gallery's order. */
  urls: string[]
  /** The piece's facts, with one note for each photograph in the gallery's order. */
  details: ProductDetails
}

// Each photograph's note takes the id of the image Medusa made for it, found by the address the
// upload returned, never by its rank. A photograph without its image refuses the piece, so the
// workflow undoes every step before it.
export const keyImageNotesStep = createStep(
  "key-image-notes",
  async ({ product, urls, details }: KeyImageNotesStepInput) => {
    if (!product) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "The created product was not found")
    }
    const image_notes = details.image_notes.map((note, position) => {
      const image = product.images.find((candidate) => candidate.url === urls[position])
      if (!image) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `No image of product ${product.id} has the uploaded URL ${urls[position]}`
        )
      }
      return { ...note, image_id: image.id }
    })
    return new StepResponse({ product_id: product.id, details: { ...details, image_notes } })
  }
)
