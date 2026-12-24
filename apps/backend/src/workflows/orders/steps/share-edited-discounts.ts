import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { shareEditedDiscounts } from "../../../lib/edited-discounts"

// Each line of an open edit given its own part of its discount (ADR 0194). It works that out from the
// line as it was bought, so running it again changes nothing, and there is nothing to undo.
export const shareEditedDiscountsStep = createStep(
  "share-edited-discounts",
  async ({ order_id }: Readonly<{ order_id: string }>, { container }) => {
    await shareEditedDiscounts(container, order_id)
    return new StepResponse(undefined)
  }
)
