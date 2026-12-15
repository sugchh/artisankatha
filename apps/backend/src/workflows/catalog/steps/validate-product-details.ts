import { productDetailsFor, type ProductDetails } from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { readListingValues } from "../../../modules/catalog/listing-values"

// The shared schema is the one check of a piece's facts. The route checks its body with the same
// schema, but a script or a test can run the workflow without the route. The values are read here,
// under the workflow's lock, so a value can't be deleted between this check and the save.
export const validateProductDetailsStep = createStep(
  "validate-product-details",
  async (input: { details: unknown }, { container }) => {
    const values = await readListingValues(container.resolve(ContainerRegistrationKeys.QUERY))
    const parsed = productDetailsFor(values).safeParse(input.details)
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "details"}: ${issue.message}`)
        .join("; ")
      throw new MedusaError(MedusaError.Types.INVALID_DATA, issues)
    }
    return new StepResponse<ProductDetails>(parsed.data)
  }
)
