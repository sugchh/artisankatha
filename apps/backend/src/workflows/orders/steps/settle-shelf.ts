import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { settleShelf } from "../../../lib/parcel-pieces"

// The shelf and the reservations of an order brought to what went of its lines (ADR 0192). It writes what
// is so with or without the edit that it stands beside, so nothing of it is undone.
export const settleShelfStep = createStep(
  "settle-shelf",
  async ({ order_id }: Readonly<{ order_id: string }>, { container }) => {
    await settleShelf(container, order_id)
    return new StepResponse({ order_id })
  }
)
