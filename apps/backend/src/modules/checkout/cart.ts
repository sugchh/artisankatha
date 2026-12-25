import { RAZORPAY, readOrderMeta, type AddressBody } from "@artisankatha/shared"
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

/**
 * What a payment is for, as the content hash reads it: the cart's lines, amount, PIN code and state, and
 * the mobile number, which counts for a cash order alone.
 */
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
    phone: text("phone") ?? undefined,
  }
}

export type AttemptCart = AttemptContent &
  Readonly<{
    id: string
    /** The account the bag belongs to, which the hold allowance counts by. */
    customer_id: string | null
    /** Whether an account holds the bag: a cart made with an email alone ties to a guest record. */
    has_account: boolean
    /** That account's own email, whose mailbox the payment limits count by (ADR 0210), never the cart's. */
    account_email: string | null
    completed: boolean
    /** The delivery address as the checkout writes it, or null while the cart holds none (ADR 0099). */
    address: AddressBody | null
    has_shipping_method: boolean
    payment_collection_id: string | null
    /** The payment sessions the cart would be completed with. */
    payment_session_ids: readonly string[]
    needs: readonly StockNeed[]
    /** Whether a piece in it was deleted since, which Medusa can make no order of. */
    has_deleted_piece: boolean
    metadata: Record<string, unknown> | null
  }>

const CART_FIELDS = [
  "id",
  "customer_id",
  "customer.has_account",
  "customer.email",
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
  customer?: { has_account?: boolean | null; email?: string | null } | null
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
 * 0190). Medusa deletes a cart's sessions when its total changes, and never brings one back, so a bag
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
  let has_deleted_piece = false
  for (const item of cart.items ?? []) {
    const variant = item?.variant
    if (item && !variant) has_deleted_piece = true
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
    account_email: (cart.customer?.has_account && cart.customer.email) || null,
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
    has_deleted_piece,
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

/** A payment online of a bag or its order, as the payment module's rows say it. */
export type OnlinePayment = Readonly<{
  id: string
  /** The Razorpay payment that the authorisation took. */
  razorpay_payment_id: string | null
  captured: boolean
  cancelled: boolean
}>

/** What Query answers of a payment for `onlinePaymentOf`. */
type PaymentRow = Readonly<{
  id: string
  provider_id?: string | null
  data?: unknown
  captured_at?: unknown
  canceled_at?: unknown
}>

const PAYMENT_FIELDS = ["id", "provider_id", "data", "captured_at", "canceled_at"] as const

/**
 * The payment online that an attempt took, from the payments of its bag: the one its data names the
 * attempt of (ADR 0168), and one that stands before one that Medusa cancelled. A payment from before
 * the store kept the attempt there counts as the attempt's.
 */
function onlinePaymentOf(
  payments: readonly (PaymentRow | null)[],
  attemptId: string
): OnlinePayment | null {
  const own = payments.filter((payment): payment is PaymentRow => {
    const { attempt_id } = (payment?.data ?? {}) as Readonly<{ attempt_id?: unknown }>
    return payment?.provider_id === RAZORPAY && (attempt_id ?? attemptId) === attemptId
  })
  const payment = own.find(({ canceled_at }) => !canceled_at) ?? own[0]
  if (!payment) return null
  const { razorpay_payment_id } = (payment.data ?? {}) as Readonly<{
    razorpay_payment_id?: unknown
  }>
  return {
    id: payment.id,
    razorpay_payment_id: typeof razorpay_payment_id === "string" ? razorpay_payment_id : null,
    captured: Boolean(payment.captured_at),
    cancelled: Boolean(payment.canceled_at),
  }
}

/** The payment online of the order that an attempt became, or null while the order holds none. */
export async function readOrderPayment(
  query: Query,
  orderId: string,
  attemptId: string
): Promise<OnlinePayment | null> {
  const { data } = await query.graph({
    entity: "order",
    fields: PAYMENT_FIELDS.map((field) => `payment_collections.payments.${field}` as const),
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  const order = data[0] as unknown as
    | Readonly<{
        payment_collections?:
          (Readonly<{ payments?: (PaymentRow | null)[] | null }> | null)[] | null
      }>
    | undefined
  const payments = (order?.payment_collections ?? []).flatMap((one) => one?.payments ?? [])
  return onlinePaymentOf(payments, attemptId)
}

/** Whether an order was cancelled. */
export async function isOrderCancelled(query: Query, orderId: string): Promise<boolean> {
  const { data } = await query.graph({
    entity: "order",
    fields: ["status"],
    filters: { id: orderId },
  })
  return data[0]?.status === "canceled"
}

/**
 * Whether a making of the attempt's order had taken its payment and failed (ADR 0190). Medusa leaves
 * that payment on the bag, and deletes the session that it was made from.
 */
export async function makingFailed(
  query: Query,
  cart: Pick<AttemptCart, "payment_collection_id">,
  attemptId: string
): Promise<boolean> {
  if (!cart.payment_collection_id) return false
  const { data } = await query.graph({
    entity: "payment",
    fields: [...PAYMENT_FIELDS],
    filters: { payment_collection_id: cart.payment_collection_id },
  })
  return onlinePaymentOf(data as unknown as PaymentRow[], attemptId) !== null
}
