import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { settleAddedPieces, writeTaxLines } from "../../../lib/added-piece"

// The pieces that an open edit adds looked at (ADR 0208): one that can't go in refused, and the others'
// tax lines put right for the price that they have now. A workflow that fails after it gets the tax lines
// back that went with the old price.
export const settleAddedPiecesStep = createStep(
  "settle-added-pieces",
  async ({ order_id }: Readonly<{ order_id: string }>, { container }) => {
    const before = await settleAddedPieces(container, order_id)
    return new StepResponse(undefined, before)
  },
  async (before, { container }) => {
    await writeTaxLines(container, before ?? [])
  }
)
