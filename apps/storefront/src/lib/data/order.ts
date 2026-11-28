import { cache } from "react"
import { z } from "zod"

import { readSessionToken } from "@/lib/medusa/cookies"
import { isUnauthorized, readStore, storePath } from "@/lib/medusa/request"
import { isOrderId, StoreOrder, toOrder, type Order } from "@/lib/order"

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

/** What the Store API's order list answers, as far as the store reads it. */
const OrderList = z.object({ orders: z.array(StoreOrder) })

/** The signed-in shopper's order with this id, or null when no order of theirs has it. */
export const readOrder = cache(async (id: string): Promise<Order | null> => {
  const token = await readSessionToken()
  if (!token || !isOrderId(id)) return null
  try {
    // The shopper's own list, asked for one id. A read by the id alone would answer anyone.
    const query = { id, limit: 1, fields: ORDER_FIELDS }
    const bearer = { authorization: `Bearer ${token}` }
    const { orders } = await readStore(OrderList, storePath`/store/orders`, query, bearer)
    const [order] = orders
    return order ? toOrder(order) : null
  } catch (error) {
    // Medusa no longer accepts this token, so nobody is signed in.
    if (isUnauthorized(error)) return null
    throw error
  }
})
