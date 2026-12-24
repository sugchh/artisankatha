import { attemptNotFound } from "@artisankatha/shared"
import type {
  MedusaNextFunction,
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import { readAttemptCart } from "../modules/checkout/cart"
import { HOLDING_STATUSES } from "../modules/checkout/holds"
import type CheckoutModuleService from "../modules/checkout/service"
import { readLinePrices } from "./bag-prices"
import { now } from "./clock"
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

/**
 * Keeps a payment attempt to the customer whose cart it holds (ADR 0098, ADR 0137): the start
 * takes a signed-in account's cart alone, so every attempt's cart has a customer, and every other
 * caller gets 404, as for an attempt that doesn't exist. A stranger can't tell the two apart.
 */
export async function refuseOthersAttempts(
  req: MedusaStoreRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const { id } = req.params
  const checkout = req.scope.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const [attempt] = await checkout.listPaymentAttempts({ id }, { select: ["cart_id"], take: 1 })
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = attempt
    ? await query.graph({
        entity: "cart",
        fields: ["customer_id"],
        filters: { id: attempt.cart_id },
      })
    : { data: [] }
  const owner = data[0]?.customer_id
  if (!owner || owner !== req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, attemptNotFound(String(id)))
  }
  next()
}

/**
 * Keeps a payment collection, and the payment sessions under it, to the customer of its cart (ADR
 * 0174), as refuseOthersCarts keeps the cart. Medusa asks nobody whose it is, and a new session takes
 * the place of the one its shopper is paying with. A collection of a cart with no customer stays open to
 * its id, as that cart does. One with no cart, such as the rest of an order that was edited, answers
 * nobody here: the operator takes that.
 */
export async function refuseOthersCollections(
  req: CartRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const { id } = req.params
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "payment_collection",
    fields: ["cart.id"],
    filters: { id },
  })
  const cartId = data[0]?.cart?.id
  if (!cartId || !(await isOpenTo(req, cartId))) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Payment collection with id '${id}' not found`
    )
  }
  next()
}

/** What a request says of a line. */
type LineBody = Readonly<{ metadata?: unknown; quantity?: unknown }>
type LinesRequest = MedusaStoreRequest<LineBody & Readonly<{ items?: unknown }>>

/** Whatever a body says of lines: itself, on a line's own routes, and each piece of a new cart's. */
function linesIn(body: LinesRequest["body"] | undefined): readonly (LineBody | null | undefined)[] {
  return [body, ...(Array.isArray(body?.items) ? body.items : [])]
}

/**
 * Refuses a cart or line write on Medusa's own store routes that carries `metadata`, on the cart or on
 * one of its pieces (ADR 0137). Medusa copies a cart's metadata, and each line's, onto the order, and
 * the payment attempt's id and its frozen delivery promise ride there: the store writes them, and a
 * shopper never does. The storefront sends none, so the refusal names no field for a shopper to fix.
 */
export function refuseCartMetadata(
  req: LinesRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  if (linesIn(req.body).some((line) => line?.metadata !== undefined)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "A cart's metadata is the store's own.")
  }
  next()
}

/**
 * Refuses a number of pieces that isn't a whole one, or is less than 1, wherever a request names one
 * (ADR 0174). Medusa takes a part of a piece and rounds it, so less than half of one is a line of none,
 * whose total the checkout can't count. The storefront sends whole numbers alone, and takes a line out
 * by its own route.
 */
export function refusePartPieces(
  req: LinesRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const numbers = linesIn(req.body).map((line) => line?.quantity)
  if (numbers.some((one) => one !== undefined && !(Number.isInteger(one) && Number(one) >= 1))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "A bag holds whole pieces only.")
  }
  next()
}

/**
 * Refuses a new address for a bag, or its move to the account that signs in, while it has a piece that
 * the shop doesn't sell any more (ADR 0173), as the start of its payment does. Medusa prices every line
 * again at both. For such a piece it has only an error of its own, which no shopper can read, and Pay
 * writes the address before it asks for the start. The shopper who is paying for this very bag writes
 * it as before, since the hold keeps its pieces, unless one was deleted: no order can be made of that.
 */
export async function refuseUnsoldPieces(
  req: CartRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const id = req.params.id!
  const checkout = req.scope.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const [held] = await checkout.listPaymentAttempts(
    { cart_id: id, status: [...HOLDING_STATUSES], expires_at: { $gt: now() } },
    { select: ["id"], take: 1 }
  )
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const isSold = held
    ? !(await readAttemptCart(query, id)).has_deleted_piece
    : (await readLinePrices(req.scope, id)) !== null
  if (!isSold) throw new Refusal("insufficient_inventory")
  next()
}
