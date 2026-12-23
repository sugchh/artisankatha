import { readOrderMeta } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { now } from "../../../lib/clock"
import { readUnreserved } from "../../../lib/unreserved"
import { findWarehouseId } from "../../../lib/warehouse"
import { CHECKOUT_MODULE } from "../../../modules/checkout"
import { settleableAt, type PaymentAttemptRow } from "../../../modules/checkout/attempt"
import { underInventoryLocks } from "../../../modules/checkout/holds"
import type CheckoutModuleService from "../../../modules/checkout/service"

export type FinishMakingOrderInput = Readonly<{ attempt_id: string }>

/** What Medusa answers when a piece can't be reserved: too few are left, or it isn't stocked there. */
const GONE: readonly string[] = [MedusaError.Types.NOT_ALLOWED, MedusaError.Types.NOT_FOUND]

/** A link of the cart's, or of its payment's, to an order. */
type OrderLink = Readonly<{
  order_id: string
  order?: Readonly<{ status: string; metadata?: Record<string, unknown> | null }> | null
}>

const LINK_FIELDS = ["order_id", "order.status", "order.metadata"] as const

// What a dead backend left out of the order it was making (ADR 0172). Medusa writes four things side
// by side once it has saved an order: its link to its cart, its link to the cart's payment, the
// cart's end and the reservation of its pieces. A backend that dies then leaves some of them and not
// the others, and once the cart's link is there Medusa's completion makes none of the rest. So settle
// gives the order what it lacks, under the attempt's lock and the cart's, before it decides: it then
// finds an order that exists, and converts the attempt to it.
//
// A line that ever had a reservation is left as it is, since Medusa keeps the row of one that was
// shipped, cancelled or edited. Each line is reserved by itself, so a piece that has gone leaves the
// others kept. The order stands all the same: the follow-up job reports it, and Create shipment
// refuses it. A lock that is held too long or a database that fails throws, and the attempt stays as
// it is for the next run. Nothing to undo: each thing written here is one that the order has to have.
export const finishMakingOrderStep = createStep(
  "finish-making-order",
  async ({ attempt_id }: FinishMakingOrderInput, { container }) => {
    const attempt = await container
      .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
      .retrievePaymentAttempt(attempt_id)
    if (!settleableAt(attempt, now())) return new StepResponse(undefined)
    const orderId = await linkOrder(container, attempt)
    if (orderId) await reserveNeverReserved(container, orderId)
    return new StepResponse(undefined)
  }
)

/** An order that stands and that names this attempt. */
const isOwn = (link: OrderLink | undefined, attemptId: string): link is OrderLink =>
  link?.order != null &&
  link.order.status !== "canceled" &&
  readOrderMeta(link.order.metadata)?.attempt_id === attemptId

/**
 * Finds the order that the attempt was making by its link to the cart or to the cart's payment, and
 * gives it the other and the cart's end: its id, or null when there is none. One whose cart doesn't
 * know it is taken up only when it was paid for online. In cash its shopper has read that it wasn't
 * placed, so it stays a leftover copy.
 */
async function linkOrder(
  container: MedusaContainer,
  attempt: Pick<PaymentAttemptRow, "id" | "cart_id" | "provider">
): Promise<string | null> {
  const { id: attemptId, cart_id } = attempt
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: ["completed_at", "payment_collection.id"],
    filters: { id: cart_id },
  })
  const payment_collection_id = carts[0]?.payment_collection?.id
  const [{ data: toCart }, { data: toPayment }] = await Promise.all([
    query.graph({ entity: "order_cart", fields: [...LINK_FIELDS], filters: { cart_id } }),
    payment_collection_id
      ? query.graph({
          entity: "order_payment_collection",
          fields: [...LINK_FIELDS],
          filters: { payment_collection_id },
        })
      : { data: [] },
  ])
  const [byCart] = toCart as unknown as OrderLink[]
  const [byPayment] = toPayment as unknown as OrderLink[]

  const own = byCart ?? (attempt.provider === "razorpay" ? byPayment : undefined)
  if (!isOwn(own, attemptId)) return null
  const { order_id } = own
  const links = container.resolve(ContainerRegistrationKeys.LINK)
  if (!byCart) {
    await links.create({ [Modules.ORDER]: { order_id }, [Modules.CART]: { cart_id } })
  }
  if (!byPayment && payment_collection_id) {
    await links.create({
      [Modules.ORDER]: { order_id },
      [Modules.PAYMENT]: { payment_collection_id },
    })
  }
  if (!carts[0]?.completed_at) {
    await container.resolve(Modules.CART).updateCarts([{ id: cart_id, completed_at: now() }])
  }
  return order_id
}

/** Reserves the pieces of an order whose reservation was never made, each line that still can be. */
async function reserveNeverReserved(container: MedusaContainer, orderId: string): Promise<void> {
  const neverReserved = async () =>
    ((await readUnreserved(container, [orderId])).get(orderId) ?? []).filter(({ never }) => never)
  const missing = await neverReserved()
  if (missing.length === 0) return
  const location_id = await findWarehouseId(container.resolve(ContainerRegistrationKeys.QUERY))
  if (!location_id) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The store has no warehouse: run setup-store"
    )
  }
  const inventory = container.resolve(Modules.INVENTORY)
  const needs = missing.flatMap((line) => line.needs)
  await underInventoryLocks(container, needs, async () => {
    // Read again under the locks: another run may have reserved them meanwhile.
    for (const { line_item_id, needs } of await neverReserved()) {
      await inventory
        .createReservationItems(needs.map((need) => ({ ...need, line_item_id, location_id })))
        .catch((error: unknown) => {
          if (!MedusaError.isMedusaError(error) || !GONE.includes(error.type)) throw error
        })
    }
  })
}
