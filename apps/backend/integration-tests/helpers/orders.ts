import { payInCash } from "./cart"
import type { CreatedPiece } from "./catalog"
import { shopper } from "./shopper"

// Orders as a shopper places them through Medusa's own routes, the way this store's checkout does:
// a bag moved to the account that signs in, its pieces, its address and its delivery, then a cash
// session and the order. Every call carries the account's token, since Medusa answers a cart that
// has a customer to that customer alone (ADR 0098). The old store's helper places cash in one
// request through its payment attempt, which comes with slice 59.

/** Where a suite delivers. */
export const DELIVERIES = {
  "700029": { city: "Kolkata", province: "in-wb" },
} as const

export type DeliveryPin = keyof typeof DELIVERIES

export type Line = Readonly<{ piece: CreatedPiece; quantity?: number }>

/** The booted backend's HTTP client, as the test runner hands it to a suite. */
type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

export type OrderPlacerDeps = Readonly<{
  api: Api
  /** The storefront's publishable key header. */
  headers: Record<string, string>
  regionId: string
}>

export type OrderPlacer = ReturnType<typeof orderPlacer>

export function orderPlacer({ api, headers, regionId }: OrderPlacerDeps) {
  return {
    /** A cash-on-delivery order by the account whose token `owner` carries; its id. */
    async placedCod(
      lines: readonly Line[],
      pin: DeliveryPin,
      owner: Record<string, string>
    ): Promise<string> {
      // A bag from before Sign in, which signing in moves to the account.
      const { data: created } = await api.post("/store/carts", { region_id: regionId }, { headers })
      const cartId: string = created.cart.id
      const as = { headers: { ...headers, ...owner } }
      await api.post(`/store/carts/${cartId}/customer`, {}, as)
      for (const { piece, quantity } of lines) {
        const line = { variant_id: piece.variant_id, quantity: quantity ?? 1 }
        await api.post(`/store/carts/${cartId}/line-items`, line, as)
      }
      const delivery = {
        first_name: "Asha",
        last_name: "Sen",
        address_1: "12 Lake Road",
        city: DELIVERIES[pin].city,
        province: DELIVERIES[pin].province,
        postal_code: pin,
        country_code: "in",
        phone: shopper().phone,
      }
      const addresses = { shipping_address: delivery, billing_address: delivery }
      await api.post(`/store/carts/${cartId}`, addresses, as)
      const { data: listing } = await api.get(`/store/shipping-options?cart_id=${cartId}`, as)
      const method = { option_id: listing.shipping_options[0].id }
      await api.post(`/store/carts/${cartId}/shipping-methods`, method, as)
      await payInCash(api, cartId, as)
      const { data: placed } = await api.post(`/store/carts/${cartId}/complete`, {}, as)
      expect(placed.type).toBe("order")
      return placed.order.id
    },
  }
}
