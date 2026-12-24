import { WorkflowResponse, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import {
  beginReturnOrderWorkflow,
  confirmReturnRequestWorkflow,
  requestItemReturnWorkflow,
} from "@medusajs/medusa/core-flows"

/** Pieces of an order's line that came back. */
export type ReturnedPiece = Readonly<{ id: string; quantity: number }>

/** The mark on a return that this opened, by which a later press knows one that a crash left half done. */
export const CAME_BACK = "parcel_came_back"

// Medusa's own return for the pieces of a parcel that the courier brought back (ADR 0171): begun, its
// pieces asked back for the reason of a return to origin, and confirmed, as Admin's Create return does
// it. It waits then for Medusa's Receive items. What fails takes back what came before it, and what a
// dead backend leaves is taken back by the next press (lib/parcel-back.ts).
export const openParcelReturnWorkflow = createWorkflow(
  "open-parcel-return",
  function (
    input: Readonly<{
      order_id: string
      location_id: string
      reason_id: string
      pieces: ReturnedPiece[]
      user_id: string
    }>
  ) {
    const change = beginReturnOrderWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        order_id: input.order_id,
        location_id: input.location_id,
        created_by: input.user_id,
        metadata: { [CAME_BACK]: true },
      })),
    })
    const return_id = transform({ change }, ({ change }) => change.return_id!)
    requestItemReturnWorkflow.runAsStep({
      input: transform({ input, return_id }, ({ input, return_id }) => ({
        return_id,
        items: input.pieces.map((piece) => ({ ...piece, reason_id: input.reason_id })),
      })),
    })
    confirmReturnRequestWorkflow.runAsStep({
      input: transform({ input, return_id }, ({ input, return_id }) => ({
        return_id,
        confirmed_by: input.user_id,
      })),
    })
    return new WorkflowResponse(return_id)
  }
)
