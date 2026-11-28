import { z } from "zod"

import type { AskedAddress } from "@/lib/address"

/** A saved address as the form shows it again: every field is text, and the phone is ten digits. */
export type SavedAddress = Readonly<Omit<AskedAddress, "country_code">>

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
})

export type StoreAddress = z.infer<typeof StoreAddress>

/** The part of a Store API cart that says whose it is and where it goes. */
export const StoreCheckout = z.object({
  customer_id: z.string().nullish(),
  shipping_address: StoreAddress.nullish(),
})

type StoreCheckout = z.infer<typeof StoreCheckout>

/** The address that a cart keeps, for the customer whose cart it is. Anyone else gets null. */
export function savedAddress(cart: StoreCheckout, customerId: string): SavedAddress | null {
  const kept = cart.shipping_address
  // A new cart's address names the country and nothing else, so a first line means a saved one.
  if (cart.customer_id !== customerId || !kept?.address_1) return null
  const text = (name: keyof SavedAddress) => kept[name] ?? ""
  return {
    first_name: text("first_name"),
    last_name: text("last_name"),
    // The field shows the ten digits, as a shopper types them.
    phone: text("phone").replace(/^\+91/, ""),
    address_1: text("address_1"),
    address_2: text("address_2"),
    city: text("city"),
    province: text("province"),
    postal_code: text("postal_code"),
  }
}

/** True when the cart is another customer's. A cart that doesn't say whose it is counts as that. */
export function isAnothersCart(cart: StoreCheckout, customerId: string): boolean {
  // Medusa answers null for nobody's. Undefined means that nobody asked it.
  return cart.customer_id !== null && cart.customer_id !== customerId
}
