"use server"

import { customerMessage, type ErrorCode } from "@artisankatha/shared"
import { refresh } from "next/cache"
import { headers } from "next/headers"
import { redirect, unstable_rethrow } from "next/navigation"
import type { GuardCode } from "@/lib/action-state"
import {
  MAX_QUANTITY,
  MOST_IN_A_BAG,
  StoreCart,
  askedQuantity,
  drawerView,
  lineOf,
  quantityAnnouncement,
  quantityIn,
  removedView,
  toBag,
  type Bag,
  type DrawerView,
  type RemovedView,
} from "@/lib/bag"
import { CART_FIELDS, readBag } from "@/lib/data/bag"
import { deliveryOf } from "@/lib/data/delivery"
import { readPiece, regionId } from "@/lib/data/pieces"
import { writeCartId } from "@/lib/medusa/cookies"
import { refusalCode } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"

/**
 * What Add to bag answers the buy row: the piece went in, with the words of the drawer that
 * confirms it, or why not, in words the row shows.
 */
export type AddToBagState =
  | Readonly<{ ok: true; drawer: DrawerView }>
  | Readonly<{
      ok: false
      code: ErrorCode | "unavailable" | "most_in_bag" | "add_failed" | GuardCode
      message: string
    }>
  | null

const UNAVAILABLE = "This piece is no longer available."
const MOST_IN_BAG = `${MOST_IN_A_BAG}.`
const ADD_FAILED = "We couldn't add this piece to your bag just now. Try again in a moment."

/**
 * Adds a piece to the shopper's bag. The buy row posts the handle, the page's variant and, for a
 * piece that can go in more than once, the quantity chosen.
 */
export async function addToBag(
  _previous: AddToBagState,
  formData: FormData
): Promise<AddToBagState> {
  // The quantity chosen, or one where the row offers none. A form's text asks for ten at most.
  const quantity = Math.max(askedQuantity(formData.get("quantity")) ?? 1, 1)
  try {
    const handle = formData.get("handle")
    const piece = typeof handle === "string" ? await readPiece(handle) : null
    // A page left open can show a variant the piece no longer has: nothing goes in.
    if (!piece || formData.get("variant") !== piece.variantId) {
      return { ok: false, code: "unavailable", message: UNAVAILABLE }
    }
    const open = await readBag()
    // A line holds ten of a piece at most: a quantity that takes it past ten writes nothing.
    if (quantityIn(open, piece.variantId) + quantity > MAX_QUANTITY) {
      return { ok: false, code: "most_in_bag", message: MOST_IN_BAG }
    }

    const { cart } = medusa().store
    const line = { variant_id: piece.variantId, quantity }
    const query = { fields: CART_FIELDS }
    const answer = open
      ? await cart.createLineItem(open.id, line, query)
      : await cart.create({ region_id: await regionId(), items: [line] }, query)
    // An answer the cart routes don't promise, or one without the piece, sets no cookie.
    const bag = toBag(StoreCart.parse(answer.cart))
    if (quantityIn(bag, piece.variantId) === 0) {
      throw new Error("The cart's answer holds no line for the piece just added.")
    }
    // The cookie names the bag before the next read, so a slow read can't lose a new bag.
    await writeCartId(bag.id)
    // The drawer's notes come from how Medusa delivers the bag now. The piece is in the bag by then,
    // so a failed read costs the notes alone, never the add (ADR 0084).
    const delivery = await deliveryOf(bag.id).catch((error: unknown) => {
      reportFailure("drawer_delivery_unavailable", error)
      return null
    })
    const drawer = drawerView(piece, bag, delivery)
    // Draw the page again, so the header's count and the buy row show the bag as it is now.
    refresh()
    return { ok: true, drawer }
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

/**
 * What a press on a bag line answers its form: a removal, with its words and what Undo adds back; a
 * quantity changed, with the phrase the status region says; or why not, at the line it was pressed
 * on, in words the line shows.
 */
export type BagLineState =
  | Readonly<{ ok: true; removed: RemovedView }>
  | Readonly<{ ok: true; removed: null; announcement: string }>
  | Readonly<{
      ok: false
      /** The line the press was on, so its form shows the failure. */
      line: string
      code: ErrorCode | "bag_changed" | "change_failed" | GuardCode
      message: string
    }>
  | null

const BAG_CHANGED = "Your bag has changed. Check it and try again."
const CHANGE_FAILED = "We couldn't change your bag just now. Try again in a moment."

/**
 * Changes one line of the shopper's bag. A line's form posts the line and the quantity a press asks
 * for, and nought removes the line. A press before the page's scripts arrive is a plain form post:
 * it is answered with the bag page loaded again (ADR 0085), which shows the change, or what stopped
 * it, as it stands, and a reload doesn't post the form twice.
 */
export async function changeBagLine(
  _previous: BagLineState,
  formData: FormData
): Promise<BagLineState> {
  const answer = await changeLine(formData)
  if (await isPlainFormPost()) redirect("/bag")
  return answer
}

/** A form the router didn't post: the router names the action it calls in a header. */
async function isPlainFormPost(): Promise<boolean> {
  return !(await headers()).has("next-action")
}

/** A failure at the line a press was on. */
const failedAt = (line: string, code: LineFailureCode, message: string): BagLineState => ({
  ok: false,
  line,
  code,
  message,
})

type LineFailureCode = Extract<NonNullable<BagLineState>, { ok: false }>["code"]

/**
 * The line a form names, as it is echoed back: an id of letters, digits and underscores, or nothing.
 * The form's text only ever picks one of the bag's own lines.
 */
const lineIdOf = (value: FormDataEntryValue | null) =>
  typeof value === "string" && /^\w{1,64}$/.test(value) ? value : ""

async function changeLine(formData: FormData): Promise<BagLineState> {
  const lineId = lineIdOf(formData.get("line"))
  const quantity = askedQuantity(formData.get("quantity"))
  if (quantity === null) return failedAt(lineId, "change_failed", CHANGE_FAILED)

  let bag: Bag | null
  try {
    bag = await readBag()
  } catch (error) {
    unstable_rethrow(error)
    // Nothing was written, so the page stays: drawing it again would read the bag again and land
    // on the error page.
    reportFailure("bag_change_failed", error)
    return failedAt(lineId, "change_failed", CHANGE_FAILED)
  }
  const line = lineOf(bag, lineId)
  if (!bag || !line) {
    // Another tab changed the bag, or it was checked out: draw it as it is.
    refresh()
    return failedAt(lineId, "bag_changed", BAG_CHANGED)
  }
  // A stopped button posts the quantity the line has before the page's scripts arrive: nothing
  // to write.
  if (quantity === line.quantity) {
    return { ok: true, removed: null, announcement: quantityAnnouncement(bag, quantity) }
  }

  try {
    const changed = await writeLine(bag.id, line.id, quantity)
    return quantity === 0
      ? { ok: true, removed: removedView(line) }
      : { ok: true, removed: null, announcement: quantityAnnouncement(changed, quantity) }
  } catch (error) {
    unstable_rethrow(error)
    // The stall refused the quantity, such as more than it has: say why, in the shared words.
    const code = refusalCode(error)
    if (code) return failedAt(lineId, code, customerMessage(code))
    reportFailure("bag_change_failed", error)
    return failedAt(lineId, "change_failed", CHANGE_FAILED)
  } finally {
    // Written, refused, or written with an answer that failed to read: draw the bag as it is.
    refresh()
  }
}

/**
 * Sets a line's quantity over Medusa's own line routes, nought deleting the line, and answers the
 * bag that is left. Medusa's address gets the bag's own ids, never the form's text. Each answer is
 * read as a cart, so one the cart routes don't promise is a failure, a delete's included.
 */
async function writeLine(cartId: string, lineId: string, quantity: number): Promise<Bag> {
  const { cart } = medusa().store
  const query = { fields: CART_FIELDS }
  const answer =
    quantity === 0
      ? (await cart.deleteLineItem(cartId, lineId, query)).parent
      : (await cart.updateLineItem(cartId, lineId, { quantity }, query)).cart
  return toBag(StoreCart.parse(answer))
}
