"use server"

import { customerMessage, type ErrorCode } from "@artisankatha/shared"
import { refresh } from "next/cache"
import { unstable_rethrow } from "next/navigation"
import type { GuardCode } from "@/lib/action-state"
import { MAX_QUANTITY, StoreCart, askedQuantity, lineOf, quantityIn, toBag } from "@/lib/bag"
import { CART_FIELDS, readBag } from "@/lib/data/bag"
import { readPiece, regionId } from "@/lib/data/pieces"
import { writeCartId } from "@/lib/medusa/cookies"
import { refusalCode } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"

/** What Add to bag answers the buy row: the piece went in, or why not, in words the row shows. */
export type AddToBagState =
  | Readonly<{ ok: true }>
  | Readonly<{
      ok: false
      code: ErrorCode | "unavailable" | "most_in_bag" | "add_failed" | GuardCode
      message: string
    }>
  | null

const UNAVAILABLE = "This piece is no longer available."
const MOST_IN_BAG = `Your bag holds ${MAX_QUANTITY} of this piece, the most it takes.`
const ADD_FAILED = "We couldn't add this piece to your bag just now. Try again in a moment."

/** Adds one of a piece to the shopper's bag. The buy row posts the handle and the page's variant. */
export async function addToBag(
  _previous: AddToBagState,
  formData: FormData
): Promise<AddToBagState> {
  try {
    const handle = formData.get("handle")
    const piece = typeof handle === "string" ? await readPiece(handle) : null
    // A page left open can show a variant the piece no longer has: nothing goes in.
    if (!piece || formData.get("variant") !== piece.variantId) {
      return { ok: false, code: "unavailable", message: UNAVAILABLE }
    }
    const open = await readBag()
    // A line holds ten of a piece at most, however often the button is pressed.
    if (quantityIn(open, piece.variantId) >= MAX_QUANTITY) {
      return { ok: false, code: "most_in_bag", message: MOST_IN_BAG }
    }

    const { cart } = medusa().store
    const line = { variant_id: piece.variantId, quantity: 1 }
    const query = { fields: CART_FIELDS }
    const answer = open
      ? await cart.createLineItem(open.id, line, query)
      : await cart.create({ region_id: await regionId(), items: [line] }, query)
    // An answer the cart routes don't promise, or one without the piece, sets no cookie.
    const bag = toBag(StoreCart.parse(answer.cart))
    if (quantityIn(bag, piece.variantId) === 0) throw new Error("The answer lacks the piece.")
    await writeCartId(bag.id)
    // Draw the page again, so the header's count and the buy row show the bag as it is now.
    refresh()
    return { ok: true }
  } catch (error) {
    // Next's own signals, such as a redirect, pass through. Nothing above sends one today.
    unstable_rethrow(error)
    // The stall refused the piece, such as one more than it has: say why, in the shared words.
    const code = refusalCode(error)
    if (code) {
      // Draw the page again, so it shows the bag as it is now, which another tab may have changed.
      refresh()
      return { ok: false, code, message: customerMessage(code) }
    }
    reportFailure("bag_add_failed", error)
    return { ok: false, code: "add_failed", message: ADD_FAILED }
  }
}

/** Changes one line of the shopper's bag. A line's form posts the line and the quantity asked for. */
export async function changeBagLine(formData: FormData): Promise<void> {
  const quantity = askedQuantity(formData.get("quantity"))
  if (quantity === null) return

  const bag = await readBag()
  const line = lineOf(bag, formData.get("line"))
  if (bag && line && quantity !== line.quantity) {
    // Medusa's address gets the bag's own ids, never the form's text. Nought removes the line.
    try {
      await medusa().store.cart.updateLineItem(bag.id, line.id, { quantity }, { fields: "id" })
    } catch (error) {
      // More than the stall has: the line keeps its quantity. Any other failure is an error.
      if (!refusalCode(error)) throw error
    }
  }
  // Draw the page again in every case, so that it shows the bag as it is now.
  refresh()
}
