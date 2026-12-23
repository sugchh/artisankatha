import type { OrderOperationsDTO, ShipmentBodyOutput } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { pressCreateShipment } from "../../../../../lib/create-shipment"
import { readOrderOperations } from "../../../../../lib/order-operations"

// GET and POST /admin/orders/:id/shipments (ADR 0141): the Order operations widget's route. Medusa
// asks for a signed-in Admin user before it runs, and the middlewares have checked the POST's body.
// A press of Create shipment or Resume shipment runs the one workflow, `prepareShipmentWorkflow`,
// under the order's locks (lib/create-shipment.ts), as the signed-in operator, with the dialog's
// optional fields made plain here. A read and a press both answer the widget's DTO, read at that
// moment. A press the workflow refuses (no phone confirmation, a courier step that failed) answers the
// refusal, and the next read shows where the shipment stopped.

async function operationsOrNotFound(
  scope: MedusaContainer,
  orderId: string
): Promise<OrderOperationsDTO> {
  const operations = await readOrderOperations(scope, orderId)
  if (!operations) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${orderId} was not found`)
  }
  return operations
}

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<OrderOperationsDTO>
) {
  res.json(await operationsOrNotFound(req.scope, req.params.id!))
}

export async function POST(
  req: AuthenticatedMedusaRequest<ShipmentBodyOutput>,
  res: MedusaResponse<OrderOperationsDTO>
) {
  const orderId = req.params.id!
  const { parcel, ewaybill_no, cod_confirmed } = req.validatedBody
  await pressCreateShipment(req.scope, {
    order_id: orderId,
    parcel,
    ewaybill_no: ewaybill_no ?? null,
    cod_confirmed: cod_confirmed === true,
    user_id: req.auth_context.actor_id,
  })
  res.json(await operationsOrNotFound(req.scope, orderId))
}
