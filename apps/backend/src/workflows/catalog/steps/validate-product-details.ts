import { ProductDetailsV1, type ProductDetails } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

// The shared schema is the one check of a piece's facts. The route checks its body with the same
// schema, but a script or a test can run the workflow without the route.
export const validateProductDetailsStep = createStep(
  "validate-product-details",
  async (input: { details: unknown }) => {
    const parsed = ProductDetailsV1.safeParse(input.details)
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "details"}: ${issue.message}`)
        .join("; ")
      throw new MedusaError(MedusaError.Types.INVALID_DATA, issues)
    }
    return new StepResponse<ProductDetails>(parsed.data)
  }
)
