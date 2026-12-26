import { AVAILABILITY_MAX_VARIANTS, AvailabilityResponse } from "@artisankatha/shared"
import { connection } from "next/server"

import { sessionHeaders } from "@/lib/data/session"
import { readCartId } from "@/lib/medusa/cookies"
import { isNotFound, isUnauthorized, readStore, storePath } from "@/lib/medusa/request"
import type { LiveStock } from "@/lib/piece"
import { reportFailure } from "@/lib/report"

/** One ask of the route: the variants, and the viewer's bag or none. */
async function askRoute(variantIds: readonly string[], cartId: string | null): Promise<LiveStock> {
  const query = cartId ? { variant_id: variantIds, cart_id: cartId } : { variant_id: variantIds }
  const headers = cartId ? await sessionHeaders() : undefined
  const { variants } = await readStore(
    AvailabilityResponse,
    storePath`/store/availability`,
    query,
    headers
  )
  return new Map(
    variants.map(({ variant_id, state, available_quantity }) => [
      variant_id,
      { state, available_quantity },
    ])
  )
}

/**
 * Each variant's state and count as the viewer sees them now, from the store's own GET
 * /store/availability (ADR 0137), read at each request and never cached. With the viewer's bag the
 * read carries their token, since a bag with a customer answers that customer alone (ADR 0098); a
 * bag the route refuses, as when the cookie or the session outlived what it names, reads as none. A variant past the
 * route's 48, one the answer leaves out, and every one when the read fails, which is reported, has
 * no read: it falls back to the catalogue's own answer, and the stall decides at the press.
 */
export async function readAvailability(
  variantIds: readonly string[],
  cartId: string | null = null
): Promise<LiveStock> {
  const asked = [...new Set(variantIds)].slice(0, AVAILABILITY_MAX_VARIANTS)
  if (asked.length === 0) return new Map()
  // A build's prerender stops here, before the catch, so its stop is no failure.
  await connection()
  try {
    try {
      return await askRoute(asked, cartId)
    } catch (error) {
      if (cartId === null || !(isNotFound(error) || isUnauthorized(error))) throw error
      return await askRoute(asked, null)
    }
  } catch (error) {
    reportFailure("stock_read_failed", error)
    return new Map()
  }
}

/**
 * The variants as the viewer sees them, with the bag the cart cookie names: for a page that asks
 * before, or without, reading the bag, so the read waits for no call to Medusa. The route refuses
 * a bag that isn't the caller's, which then reads as none.
 */
export async function readViewerAvailability(variantIds: readonly string[]): Promise<LiveStock> {
  return readAvailability(variantIds, await readCartId())
}
