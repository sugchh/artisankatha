import type {
  MedusaNextFunction,
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/**
 * Keeps an order to its own customer (ADR 0101). Medusa answers GET /store/orders/:id to anyone who
 * sends the id and the publishable key, with the email, the phone and the address, and its transfer
 * routes answer the same to any customer's token. The store's checkout needs an account, so every
 * order has a customer: every other caller gets 404, in Medusa's own words for an order it doesn't
 * have, and an order it doesn't have answers the same, so a stranger can't tell the two apart.
 */
export async function refuseOthersOrders(
  req: MedusaStoreRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const { id } = req.params
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["customer_id"], filters: { id } })
  const owner = data[0]?.customer_id
  if (!owner || owner !== req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order with id: ${id} was not found`)
  }
  next()
}
