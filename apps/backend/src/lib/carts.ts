import type {
  MedusaNextFunction,
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { Refusal } from "./errors"

/** A store request after Medusa's own check of the customer's token, which may find none. */
type CartRequest = MedusaStoreRequest<{ cart_id?: unknown }, { cart_id?: unknown }>

/** Where a route names the cart it is about, and the one place the rule reads it. */
type CartLocator = (req: CartRequest) => unknown

/**
 * Keeps a cart that has a customer to that customer (ADR 0098). Medusa answers a cart to anyone who
 * sends its id, with the customer's email and address, and changes or moves it the same way. Its
 * own check of the token runs on every store route before this one, and leaves the customer it
 * verified on the request. So a cart tied to one customer answers 404 to everyone else, in Medusa's
 * own words for a cart it doesn't have, and a cart it doesn't have answers the same here, before
 * any other check: a stranger can't tell the two apart. A cart with no customer, a bag before Sign
 * in, stays open to its id. Each route names where its cart is, the one place its handler reads
 * it, so an id sent anywhere else changes nothing, and an id there that isn't text answers 404 too.
 */
export function refuseOthersCarts(cartOf: CartLocator) {
  return async (req: CartRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
    const id = cartOf(req)
    if (id === undefined) return next()
    if (typeof id !== "string" || !(await isOpenTo(req, id))) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Cart with id '${String(id)}' not found`)
    }
    next()
  }
}

/** Whether the store has the cart, and it is the caller's or no customer's. */
async function isOpenTo(req: CartRequest, id: string): Promise<boolean> {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "cart", fields: ["customer_id"], filters: { id } })
  const owner = data[0]?.customer_id
  return data[0] !== undefined && (!owner || owner === req.auth_context?.actor_id)
}

/**
 * Refuses an order of a cart that no signed-in account holds, with sign_in_required: the store's
 * checkout needs an account (ADR 0100). It runs after refuseOthersCarts, so a cart that has a
 * customer and reaches it is the caller's own, and a cart without one is a bag before Sign in.
 */
export async function refuseGuestCarts(
  req: CartRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const filters = { id: req.params.id }
  const { data } = await query.graph({ entity: "cart", fields: ["customer_id"], filters })
  if (!data[0]?.customer_id) throw new Refusal("sign_in_required")
  next()
}
