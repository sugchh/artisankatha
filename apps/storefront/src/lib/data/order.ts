import { OrderViewResponse, type OrderViewDTO } from "@artisankatha/shared"
import { cache } from "react"

import { readSessionToken } from "@/lib/medusa/cookies"
import { isNotFound, isUnauthorized, readStore, storePath } from "@/lib/medusa/request"

// A Medusa order's id: "order_" and 26 capital letters and digits.
const ORDER_ID = /^order_[0-9A-Z]{26}$/

/** No session the backend accepts: the page asks Sign in to look at the session again. */
export const SIGNED_OUT = "signed-out"

/**
 * The signed-in shopper's order with this id, as the backend's order view answers it (ADR 0101);
 * null when their account has no such order; or SIGNED_OUT without a session the backend accepts.
 * Another account's order and an id that names none answer alike.
 */
export const readOrderView = cache(
  async (id: string): Promise<OrderViewDTO | null | typeof SIGNED_OUT> => {
    const token = await readSessionToken()
    if (!token) return SIGNED_OUT
    if (!ORDER_ID.test(id)) return null
    try {
      const bearer = { authorization: `Bearer ${token}` }
      const path = storePath`/store/customers/me/orders/${id}`
      return await readStore(OrderViewResponse, path, {}, bearer)
    } catch (error) {
      if (isNotFound(error)) return null
      // Medusa no longer accepts this token, so nobody is signed in.
      if (isUnauthorized(error)) return SIGNED_OUT
      throw error
    }
  }
)
