import { headers } from "next/headers"
import { connection } from "next/server"
import { z } from "zod"

import type { AddressValues, SavedAddress } from "@/lib/addresses"
import { toBag, type Bag } from "@/lib/bag"
import { savedAddress } from "@/lib/checkout"
import { readCustomer, readSavedAddresses, type Customer } from "@/lib/data/account"
import { openCart, type CartPath } from "@/lib/data/bag"
import { handlesOf, readPiecesByHandle } from "@/lib/data/bag-lines"
import { regionId } from "@/lib/data/pieces"
import { noneOnceEnded } from "@/lib/ended-session"
import { readStore, storePath } from "@/lib/medusa/request"
import { toPayments, type Payment } from "@/lib/payment"
import type { PieceFacts } from "@/lib/piece"
import { reportFailure } from "@/lib/report"

/** What the Store API answers for the region's ways to pay, as far as the store reads it. */
const PaymentProviders = z.object({ payment_providers: z.array(z.object({ id: z.string() })) })

/**
 * What the checkout reads from a cart beside the bag: whose cart it is, and where it goes, with the
 * landmark in the address's metadata, which Medusa's own cart routes allow only because the backend
 * allows the shared list on them (ADR 0136).
 */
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
  "shipping_address.metadata",
] satisfies CartPath[]

/** What the checkout page shows: who is signed in, their bag, where it goes, and their addresses. */
export type Checkout = Readonly<{
  customer: Customer
  bag: Bag | null
  /** The address the bag holds. */
  address: AddressValues | null
  /** The addresses the account keeps, the default first. */
  saved: readonly SavedAddress[]
  /** The attempt whose payment is there, while no order is made of it yet (ADR 0196), or null. */
  paidAttempt: string | null
}>

/**
 * The checkout of the shopper who is signed in, or null when nobody is, with the bag as of today (ADR
 * 0194): as its page opens ("today"), or at a press of Pay or Place order. Both have the store look
 * whether the bag is paid for already (ADR 0196). The page that a press draws again doesn't, since the
 * press has looked, and Razorpay's window waits for that page.
 */
export async function readCheckout(asOf: "today" | "press" = "today"): Promise<Checkout | null> {
  const payment = asOf === "press" || !(await headers()).has("next-action")
  // Three reads that don't wait for each other.
  const cartRead = openCart(OWNER_AND_ADDRESS, { payment }).catch(
    // The customer's read says the same of a session that is over: nobody is signed in.
    (error: unknown) => noneOnceEnded(error) ?? { cart: null, paidAttempt: null }
  )
  const reads = [readCustomer(), cartRead, readSavedAddresses()] as const
  const [customer, { cart, paidAttempt }, saved] = await Promise.all(reads)
  if (!customer) return null
  return {
    paidAttempt,
    customer,
    bag: cart ? toBag(cart) : null,
    saved,
    // A cart's address is shown only to the customer whose cart it is.
    address: cart ? savedAddress(cart, customer.id) : null,
  }
}

/** The ways to pay in the store's region that Medusa offers and the store has a name for. */
export async function readPayments(): Promise<Payment[]> {
  // The request first: a build that draws the checkout ahead of time must not ask Medusa (ADR 0048).
  await connection()
  const query = { region_id: await regionId(), fields: "id" }
  const path = storePath`/store/payment-providers`
  const { payment_providers } = await readStore(PaymentProviders, path, query)
  return toPayments(payment_providers)
}

/**
 * The facts of each piece in the bag that the store still shows, from the cached read a piece's
 * page makes, for what cash on delivery says before a PIN code is answered. A read that fails is
 * reported and leaves its piece out: the PIN code's answer judges the whole bag at the backend.
 */
export async function readBagFacts(bag: Bag): Promise<PieceFacts[]> {
  const pieces = await readPiecesByHandle(handlesOf(bag), (error) => {
    reportFailure("checkout_piece_read_failed", error)
    return null
  })
  return [...pieces.values()].flatMap((piece) => (piece ? [piece.facts] : []))
}
