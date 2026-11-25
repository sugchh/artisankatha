import { FetchError } from "@medusajs/js-sdk"

import { toBag, type Bag } from "@/lib/bag"
import { isAnothersCart, savedAddress, type SavedAddress } from "@/lib/checkout"
import { readCustomer, type Customer } from "@/lib/data/account"
import { readCart } from "@/lib/data/bag"
import { regionId } from "@/lib/data/pieces"
import { toDelivery, type Delivery } from "@/lib/delivery"
import { readCartId } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"
import { toPayment, type Payment } from "@/lib/payment"

/** What the checkout reads from a cart beside the bag: whose cart it is, and where it goes. */
const OWNER_AND_ADDRESS = [
  "customer.id",
  "shipping_address.first_name",
  "shipping_address.last_name",
  "shipping_address.phone",
  "shipping_address.address_1",
  "shipping_address.address_2",
  "shipping_address.city",
  "shipping_address.province",
  "shipping_address.postal_code",
]

/** What the checkout page shows: who is signed in, their bag, and the address they saved. */
export type Checkout = Readonly<{
  customer: Customer
  bag: Bag | null
  address: SavedAddress | null
  /** True when the cart is tied to another customer. */
  isAnothers: boolean
}>

/** The checkout of the shopper who is signed in, or null when nobody is. */
export async function readCheckout(): Promise<Checkout | null> {
  // Two reads that don't wait for each other.
  const [customer, cart] = await Promise.all([readCustomer(), readCart(OWNER_AND_ADDRESS)])
  if (!customer) return null
  return {
    customer,
    bag: cart ? toBag(cart) : null,
    // A cart's address is shown only to the customer whose cart it is.
    address: cart ? savedAddress(cart, customer.id) : null,
    isAnothers: cart ? isAnothersCart(cart, customer.id) : false,
  }
}

/** How Medusa delivers the cart that the cookie names, or null when it offers no way. */
export async function readDelivery(): Promise<Delivery | null> {
  const cart_id = await readCartId()
  if (!cart_id) return null
  try {
    const query = { cart_id, fields: "id,name" }
    const { shipping_options } = await medusa().store.fulfillment.listCartOptions(query)
    return toDelivery(shipping_options)
  } catch (error) {
    // Medusa no longer has this cart.
    if (error instanceof FetchError && error.status === 404) return null
    throw error
  }
}

/** How a shopper pays in the store's region, or null when Medusa offers no way the store names. */
export async function readPayment(): Promise<Payment | null> {
  const query = { region_id: await regionId(), fields: "id" }
  const { payment_providers } = await medusa().store.payment.listPaymentProviders(query)
  return toPayment(payment_providers)
}
