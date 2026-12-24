import type { About } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"
import { createStep } from "@medusajs/framework/workflows-sdk"

import { isOwnFile } from "../../../lib/own-storage"

// Refuses a photograph whose address the store's own file storage didn't give, whatever the editor
// checked, and says which one.
export const checkPhotographsStep = createStep(
  "check-photographs",
  async (photographs: About["photographs"]) => {
    const other = photographs.findIndex(({ url }) => !isOwnFile(url))
    if (other === -1) return
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Photograph ${other + 1} isn't one of the store's own. Choose a piece's photograph, or upload one.`
    )
  }
)
