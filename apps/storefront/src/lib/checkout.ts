import { indianMobileDigits } from "@artisankatha/shared"
import { z } from "zod"

import type { AddressValues } from "@/lib/addresses"

/** Who checks out: the account's name and email, which the form shows as text. */
export type CheckoutAccount = Readonly<{ name: string; email: string }>

/** The heading of the list of what to fix: "Fix 2 things to continue". */
export function problemsHeading(count: number): string {
  return `Fix ${count} ${count === 1 ? "thing" : "things"} to continue`
}

/** A Store API address, with the fields that the store writes. Medusa answers null for an empty one. */
export const StoreAddress = z.object({
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  phone: z.string().nullish(),
  address_1: z.string().nullish(),
  address_2: z.string().nullish(),
  city: z.string().nullish(),
  province: z.string().nullish(),
  postal_code: z.string().nullish(),
  // Medusa's address has no field for a landmark, so the store keeps it here.
  metadata: z.object({ landmark: z.string().nullish() }).nullish(),
})

export type StoreAddress = z.infer<typeof StoreAddress>

/** The landmark that an address keeps, or null. */
export function landmarkOf(address: StoreAddress): string | null {
  return address.metadata?.landmark || null
}

/** The part of a Store API cart that says whose it is and where it goes. */
export const StoreCheckout = z.object({
  customer_id: z.string().nullish(),
  shipping_address: StoreAddress.nullish(),
})

type StoreCheckout = z.infer<typeof StoreCheckout>

/** The address that a cart keeps, for the customer whose cart it is. Anyone else gets null. */
export function savedAddress(cart: StoreCheckout, customerId: string): AddressValues | null {
  const kept = cart.shipping_address
  // A new cart's address names the country and nothing else, so a first line means a saved one.
  if (cart.customer_id !== customerId || !kept?.address_1) return null
  return {
    first_name: kept.first_name ?? "",
    last_name: kept.last_name ?? "",
    // The field shows the ten digits, as a shopper types them.
    phone: indianMobileDigits(kept.phone ?? ""),
    address_1: kept.address_1,
    address_2: kept.address_2 ?? "",
    landmark: landmarkOf(kept) ?? "",
    city: kept.city ?? "",
    province: kept.province ?? "",
    postal_code: kept.postal_code ?? "",
  }
}

/** True when the cart is another customer's. A cart that doesn't say whose it is counts as that. */
export function isAnothersCart(cart: StoreCheckout, customerId: string): boolean {
  // Medusa answers null for nobody's. Undefined means that nobody asked it.
  return cart.customer_id !== null && cart.customer_id !== customerId
}
