import { FetchError } from "@medusajs/js-sdk"
import { cache } from "react"

import { readSessionToken } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"
import { isOrderId, toOrder, type Order } from "@/lib/order"

/** What an order's page reads. Medusa's list takes a whole part, such as every field of a line. */
const ORDER_FIELDS = [
  "display_id",
  "status",
  "payment_status",
  "item_total",
  "shipping_total",
  "total",
  "*items",
  "*shipping_address",
  "*shipping_methods",
  "*payment_collections.payments",
].join(",")

/** The signed-in shopper's order with this id, or null when no order of theirs has it. */
export const readOrder = cache(async (id: string): Promise<Order | null> => {
  const token = await readSessionToken()
  if (!token || !isOrderId(id)) return null
  try {
    // The shopper's own list, asked for one id. A read by the id alone would answer anyone.
    const query = { id, limit: 1, fields: ORDER_FIELDS }
    const bearer = { authorization: `Bearer ${token}` }
    const { orders } = await medusa().store.order.list(query, bearer)
    const [order] = orders
    return order ? toOrder(order) : null
  } catch (error) {
    // Medusa no longer accepts this token, so nobody is signed in.
    if (error instanceof FetchError && error.status === 401) return null
    throw error
  }
})
