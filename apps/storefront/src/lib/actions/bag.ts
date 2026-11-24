"use server"

import { refresh } from "next/cache"
import { MAX_QUANTITY, askedQuantity, lineOf, quantityIn, toBag } from "@/lib/bag"
import { CART_FIELDS, readBag } from "@/lib/data/bag"
import { readPiece, regionId } from "@/lib/data/pieces"
import { writeCartId } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"

/** Adds one of a piece to the shopper's bag. The form on the piece's page posts the handle. */
export async function addToBag(formData: FormData): Promise<void> {
  const handle = formData.get("handle")
  const piece = typeof handle === "string" ? await readPiece(handle) : null
  if (!piece) return

  const { cart } = medusa().store
  const line = { variant_id: piece.variantId, quantity: 1 }
  const query = { fields: CART_FIELDS }
  const open = await readBag()
  // A line holds ten of a piece at most, however often the button is pressed.
  if (quantityIn(open, piece.variantId) >= MAX_QUANTITY) return
  const answer = open
    ? await cart.createLineItem(open.id, line, query)
    : await cart.create({ region_id: await regionId(), items: [line] }, query)
  await writeCartId(toBag(answer.cart).id)
}

/** Changes one line of the shopper's bag. A line's form posts the line and the quantity asked for. */
export async function changeBagLine(formData: FormData): Promise<void> {
  const quantity = askedQuantity(formData.get("quantity"))
  if (quantity === null) return

  const bag = await readBag()
  const line = lineOf(bag, formData.get("line"))
  if (bag && line && quantity !== line.quantity) {
    // Medusa's address gets the bag's own ids, never the form's text. Nought removes the line.
    await medusa().store.cart.updateLineItem(bag.id, line.id, { quantity }, { fields: "id" })
  }
  // Draw the page again in every case, so that it shows the bag as it is now.
  refresh()
}
