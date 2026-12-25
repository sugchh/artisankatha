import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { refuseAddedPieces } from "../../../lib/added-piece"

// An open edit that adds a piece which can't go in refused (ADR 0208).
export const refuseAddedPiecesStep = createStep(
  "refuse-added-pieces",
  async ({ order_id }: Readonly<{ order_id: string }>, { container }) => {
    await refuseAddedPieces(container, order_id)
    return new StepResponse(undefined)
  }
)
