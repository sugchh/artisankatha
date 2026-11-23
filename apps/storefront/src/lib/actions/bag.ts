"use server"

import { toBag } from "@/lib/bag"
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
  const answer = open
    ? await cart.createLineItem(open.id, line, query)
    : await cart.create({ region_id: await regionId(), items: [line] }, query)
  await writeCartId(toBag(answer.cart).id)
}
