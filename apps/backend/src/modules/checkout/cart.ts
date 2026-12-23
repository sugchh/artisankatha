import { readOrderMeta, type AddressBody } from "@artisankatha/shared"
import type { BigNumberInput } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { deliveryAddressOf } from "../../lib/addresses"
import { paiseOf } from "../../lib/money"
import type { Query } from "../../lib/warehouse"
import type { contentHashOfCart } from "./content-hash"
import type { StockNeed } from "./holds"

// The cart as the start and settle of a payment read it (ADR 0137): one read through Query, shaped
// once into what the checks, the content hash and the hold need. A line's need of stock is counted
// per inventory item, since a variant may need several units of one, so the hold and its lines
// speak the inventory's own language: the keys Medusa's reserveInventoryStep locks.

/** What a payment is for, as the content hash reads it: the cart's lines, amount, PIN code and state. */
export type AttemptContent = Parameters<typeof contentHashOfCart>[0]

/** The fields of a cart that its content is read from, as Query and Medusa's order hook hand them. */
export type ContentSource = Readonly<{
  total: BigNumberInput
  items?:
    | readonly (Readonly<{
        id: string
        variant_id?: string | null
        quantity: BigNumberInput
      }> | null)[]
    | null
  shipping_address?: Readonly<Record<string, unknown>> | null
}>

/**
 * A cart's content, the one shaping that both the start, which stores its hash, and the order
 * hook, which compares it, read: so the two can't drift apart and refuse every order.
 */
export function attemptContentOf(cart: ContentSource): AttemptContent {
  const address = cart.shipping_address
  const text = (key: string) => {
    const value = address?.[key]
    return typeof value === "string" ? value : null
  }
  return {
    lines: (cart.items ?? []).flatMap((item) =>
      item ? [{ variant_id: item.variant_id ?? item.id, quantity: Number(item.quantity) }] : []
    ),
    amount_paise: paiseOf(cart.total),
    postal_code: text("postal_code"),
    province: text("province"),
  }
}

export type AttemptCart = AttemptContent &
  Readonly<{
    id: string
    /** The account the bag belongs to, which the hold allowance counts by. */
    customer_id: string | null
    /** Whether an account holds the bag: a cart made with an email alone ties to a guest record. */
    has_account: boolean
    completed: boolean
    /** The delivery address as the checkout writes it, or null while the cart holds none (ADR 0099). */
    address: AddressBody | null
    has_shipping_method: boolean
    payment_collection_id: string | null
    /** The payment sessions the cart would be completed with. */
    payment_session_ids: readonly string[]
    needs: readonly StockNeed[]
    metadata: Record<string, unknown> | null
  }>

const CART_FIELDS = [
  "id",
  "customer_id",
  "customer.has_account",
  "completed_at",
  "total",
  "metadata",
  "items.id",
  "items.variant_id",
  "items.quantity",
  "items.variant.manage_inventory",
  "items.variant.allow_backorder",
  "items.variant.inventory_items.inventory_item_id",
  "items.variant.inventory_items.required_quantity",
  "shipping_address.*",
  "shipping_methods.id",
  "payment_collection.id",
  "payment_collection.payment_sessions.id",
] as const

/** What Query answers for CART_FIELDS. */
type CartRow = ContentSource & {
  id: string
  customer_id?: string | null
  customer?: { has_account?: boolean | null } | null
  completed_at?: Date | string | null
  metadata?: Record<string, unknown> | null
  items?: ({
    id: string
    variant_id?: string | null
    quantity: BigNumberInput
    variant?: {
      manage_inventory?: boolean | null
      allow_backorder?: boolean | null
      inventory_items?: ({ inventory_item_id: string; required_quantity?: unknown } | null)[] | null
    } | null
  } | null)[]
  shipping_methods?: ({ id: string } | null)[] | null
  payment_collection?: { id: string; payment_sessions?: ({ id: string } | null)[] | null } | null
}

/**
 * Whether a cart would be completed with the attempt's own payment session, and with no other (ADR
 * 0169). Medusa deletes a cart's sessions when its total changes, and never brings one back, so a bag
 * that was changed and put back holds what the attempt is for and no session to pay for it with.
 */
export function holdsSessionOf(
  attempt: Readonly<{ payment_session_id: string | null }>,
  sessionIds: readonly string[]
): boolean {
  return sessionIds.length > 0 && sessionIds.every((id) => id === attempt.payment_session_id)
}

/** The cart, or Medusa's 404 when there is none. */
export async function readAttemptCart(query: Query, cartId: string): Promise<AttemptCart> {
  const { data } = await query.graph({
    entity: "cart",
    fields: [...CART_FIELDS],
    filters: { id: cartId },
  })
  const cart = data[0] as CartRow | undefined
  if (!cart) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Cart with id: ${cartId} was not found`)
  }

  const needed = new Map<string, { quantity: number; allow_backorder: boolean }>()
  for (const item of cart.items ?? []) {
    const variant = item?.variant
    if (!item || !variant?.manage_inventory) continue
    for (const link of variant.inventory_items ?? []) {
      if (!link) continue
      const units = Math.max(1, Number(link.required_quantity) || 1) * Number(item.quantity)
      const current = needed.get(link.inventory_item_id)
      needed.set(link.inventory_item_id, {
        quantity: (current?.quantity ?? 0) + units,
        allow_backorder: (current?.allow_backorder ?? false) || variant.allow_backorder === true,
      })
    }
  }
  const collection = cart.payment_collection
  return {
    ...attemptContentOf(cart),
    id: cart.id,
    customer_id: cart.customer_id ?? null,
    has_account: cart.customer?.has_account === true,
    completed: Boolean(cart.completed_at),
    address: deliveryAddressOf(cart.shipping_address),
    has_shipping_method: (cart.shipping_methods ?? []).some((method) => method !== null),
    payment_collection_id: collection?.id ?? null,
    payment_session_ids: (collection?.payment_sessions ?? []).flatMap((session) =>
      session ? [session.id] : []
    ),
    needs: [...needed.entries()]
      .map(([inventory_item_id, need]) => ({ inventory_item_id, ...need }))
      .sort((a, b) => a.inventory_item_id.localeCompare(b.inventory_item_id)),
    metadata: cart.metadata ?? null,
  }
}

/** The order a cart became, and the attempt its metadata names, or null while it is no order. */
export type CartOrder = Readonly<{ order_id: string; attempt_id: string | null }>

export async function readCartOrder(query: Query, cartId: string): Promise<CartOrder | null> {
  const { data } = await query.graph({
    entity: "order_cart",
    fields: ["order_id", "order.metadata"],
    filters: { cart_id: cartId },
  })
  const link = data.find((row) => row.order_id)
  if (!link) return null
  return {
    order_id: link.order_id,
    attempt_id: readOrderMeta(link.order?.metadata)?.attempt_id ?? null,
  }
}
