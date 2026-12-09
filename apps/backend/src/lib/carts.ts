import type {
  MedusaNextFunction,
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/** A store request after Medusa's own check of the customer's token, which may find none. */
type CartRequest = MedusaStoreRequest<{ cart_id?: unknown }>

/** The cart a request is about: the id in its path, or the `cart_id` a payment collection asks for. */
function cartIdOf(req: CartRequest): unknown {
  return req.params.id ?? req.body?.cart_id
}

/**
 * Keeps a cart that has a customer to that customer (ADR 0098). Medusa answers a cart to anyone who
 * sends its id, with the customer's email and address, and changes or moves it the same way. Its
 * own check of the token runs on every store route before this one, and leaves the customer it
 * verified on the request. So a cart tied to one customer answers 404 to everyone else, in Medusa's
 * own words for a cart it doesn't have, and a cart it doesn't have answers the same here, before
 * any other check: a stranger can't tell the two apart. A cart with no customer, a bag before Sign
 * in, stays open to its id.
 */
export async function refuseOthersCarts(
  req: CartRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const id = cartIdOf(req)
  if (typeof id !== "string") return next()
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "cart", fields: ["customer_id"], filters: { id } })
  const owner = data[0]?.customer_id
  if (!data[0] || (owner && owner !== req.auth_context?.actor_id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Cart with id '${id}' not found`)
  }
  next()
}
