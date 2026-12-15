import { isIndianPin } from "@artisankatha/shared"
import { connection } from "next/server"
import { z } from "zod"

import type { AddressValues, SavedAddress } from "@/lib/addresses"
import { toBag, type Bag } from "@/lib/bag"
import { lookupAnswer, savedAddress, type DeliveryLookupAnswer } from "@/lib/checkout"
import { readCustomer, readSavedAddresses, type Customer } from "@/lib/data/account"
import { readCart } from "@/lib/data/bag"
import { handlesOf, readPiecesByHandle } from "@/lib/data/bag-lines"
import { regionId } from "@/lib/data/pieces"
import { readPincode } from "@/lib/data/pincode"
import { readStore, storePath } from "@/lib/medusa/request"
import { toPayments, type Payment } from "@/lib/payment"
import type { PieceFacts } from "@/lib/piece"
import { reportFailure } from "@/lib/report"

/** What the Store API answers for the region's ways to pay, as far as the store reads it. */
const PaymentProviders = z.object({ payment_providers: z.array(z.object({ id: z.string() })) })

/**
 * What the checkout reads from a cart beside the bag: whose cart it is, and where it goes. The address
 * comes whole: Medusa leaves out its metadata, which holds the landmark, when it is named alone.
 */
const OWNER_AND_ADDRESS = ["customer.id", "*shipping_address"]

/** What the checkout page shows: who is signed in, their bag, where it goes, and their addresses. */
export type Checkout = Readonly<{
  customer: Customer
  bag: Bag | null
  /** The address the bag holds. */
  address: AddressValues | null
  /** The addresses the account keeps, the default first. */
  saved: readonly SavedAddress[]
}>

/** The checkout of the shopper who is signed in, or null when nobody is. */
export async function readCheckout(): Promise<Checkout | null> {
  // Three reads that don't wait for each other.
  const reads = [readCustomer(), readCart(OWNER_AND_ADDRESS), readSavedAddresses()] as const
  const [customer, cart, saved] = await Promise.all(reads)
  if (!customer) return null
  return {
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
 * The answer for the PIN code the checkout opens with, a saved address's or the bag's, read before
 * the first paint, so the dates and cash on delivery stand without the PIN code typed again. It is
 * asked as for paying online, the way chosen as the page opens. A PIN code off the rule has no
 * answer, and a read that fails is reported and leaves the form to ask as the shopper types.
 */
export async function readSavedPinAnswer(
  pincode: string,
  cartId: string
): Promise<DeliveryLookupAnswer | null> {
  if (!isIndianPin(pincode)) return null
  try {
    const answer = await readPincode(pincode, { kind: "bag", cartId, mode: "prepaid" })
    return lookupAnswer(pincode, answer)
  } catch (error) {
    reportFailure("checkout_pin_prefill_failed", error)
    return null
  }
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
