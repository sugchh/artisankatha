"use server"

import { customerMessage, type ErrorCode } from "@artisankatha/shared"
import { refresh } from "next/cache"
import { headers } from "next/headers"
import { redirect, unstable_rethrow } from "next/navigation"
import type { GuardCode } from "@/lib/action-state"
import { checkoutPath } from "@/lib/auth-return-path"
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
  updatedAnnouncement,
  type Bag,
  type BagLine,
  type DrawerView,
  type LineFix,
  type RemovedView,
} from "@/lib/bag"
import { CART_FIELDS, readBag } from "@/lib/data/bag"
import { handlesOf, readPiecesByHandle } from "@/lib/data/bag-lines"
import { deliveryOf } from "@/lib/data/delivery"
import { readPiece, regionId } from "@/lib/data/pieces"
import { readSession, sessionHeaders } from "@/lib/data/session"
import { readPauseNotice } from "@/lib/data/storefront"
import { signInOnceEnded } from "@/lib/ended-session"
import { writeCartId } from "@/lib/medusa/cookies"
import { refusalCode } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { isMadeToOrder, type PieceDetail, type PieceFacts } from "@/lib/piece"
import { reportFailure } from "@/lib/report"

/**
 * What Add to bag answers the buy row: the piece went in, with the words of the drawer that
 * confirms it, or why not, in words the row shows.
 */
export type AddToBagState =
  | Readonly<{ ok: true; drawer: DrawerView; checkoutHref: string }>
  | Readonly<{
      ok: false
      code: ErrorCode | "unavailable" | "most_in_bag" | "one_at_a_time" | "add_failed" | GuardCode
      message: string
    }>
  | null

const UNAVAILABLE = "This piece is no longer available."
const MOST_IN_BAG = `${MOST_IN_A_BAG}.`
const ONE_AT_A_TIME = "This piece is made to order, so your bag takes one of it."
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
  const handle = formData.get("handle")
  try {
    const variantId = formData.get("variant")
    const piece = typeof handle === "string" ? await readPiece(handle) : null
    // A page left open can show a variant the piece no longer has: nothing goes in.
    const variant = piece?.variants.find((candidate) => candidate.id === variantId)
    if (!piece || typeof variantId !== "string" || !variant) {
      return { ok: false, code: "unavailable", message: UNAVAILABLE }
    }
    const open = await readBag()
    // A line holds ten of a piece at most: a quantity that takes it past ten writes nothing. A
    // made-to-order piece's days are for one, so its line holds one, and a second writes nothing.
    const held = quantityIn(open, variantId) + quantity
    if (isMadeToOrder(piece.facts.stock_nature) && held > 1) {
      return { ok: false, code: "one_at_a_time", message: ONE_AT_A_TIME }
    }
    if (held > MAX_QUANTITY) {
      return { ok: false, code: "most_in_bag", message: MOST_IN_BAG }
    }
    // The drawer says whether the whole bag takes cash, so the bag's other pieces are read before
    // the write: a read that fails fails the add, and nothing is written (ADR 0114).
    const facts = await bagFacts(open, piece)

    const { cart } = medusa().store
    const line = { variant_id: variantId, quantity }
    const query = { fields: CART_FIELDS }
    // A signed-in shopper's new bag is theirs from its first piece.
    const as = await sessionHeaders()
    const answer = open
      ? await cart.createLineItem(open.id, line, query, as)
      : await cart.create({ region_id: await regionId(), items: [line] }, query, as)
    // An answer the cart routes don't promise, or one without the piece, sets no cookie.
    const added = toBag(StoreCart.parse(answer.cart))
    if (quantityIn(added, variantId) === 0) {
      throw new Error("The cart's answer holds no line for the piece just added.")
    }
    // The cookie names the bag before the next read, so a slow read can't lose a new bag.
    await writeCartId(added.id)
    const bag = await withTodaysPrices(added, variantId)
    // The drawer's notes come from how Medusa delivers the bag now. The piece is in the bag by then,
    // so a failed read costs the notes alone, never the add (ADR 0084).
    const delivery = await deliveryOf(bag.id).catch((error: unknown) => {
      reportFailure("drawer_delivery_unavailable", error)
      return null
    })
    const drawer = drawerView(piece, variantId, bag, delivery, facts, await readPauseNotice())
    // The drawer's Checkout: the checkout, or Sign in returning to it (ADR 0092).
    const checkoutHref = checkoutPath((await readSession()) !== null)
    // Draw the page again, so the header's count and the buy row show the bag as it is now.
    refresh()
    return { ok: true, drawer, checkoutHref }
  } catch (error) {
    // Next's own signals, such as a redirect, pass through. Nothing above sends one today.
    unstable_rethrow(error)
    signInOnceEnded(error, `/products/${handle}`)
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
 * The bag an add answered, with its other pieces at today's price too, as the bag's page shows them (ADR
 * 0194): Medusa prices only the piece that went in. The piece is in the bag by then, so a read that fails
 * leaves the add's own answer.
 */
async function withTodaysPrices(added: Bag, variantId: string): Promise<Bag> {
  if (added.lines.every((line) => line.variantId === variantId)) return added
  const today = await readBag("today").catch((error: unknown) => {
    reportFailure("drawer_bag_unavailable", error)
    return null
  })
  return today && quantityIn(today, variantId) > 0 ? today : added
}

/**
 * The facts of every piece in the bag once this piece is in it: this piece's, and each other's,
 * read as the bag page reads it, from the cache. A piece the store no longer shows has none to
 * read: its line takes no part in the bag's cash. A read that fails throws, so the add writes
 * nothing.
 */
async function bagFacts(bag: Bag | null, piece: PieceDetail): Promise<PieceFacts[]> {
  const handles = handlesOf(bag).filter((handle) => handle !== piece.handle)
  const others = await readPiecesByHandle(handles, (error) => {
    throw error
  })
  return [piece.facts, ...[...others.values()].flatMap((other) => (other ? [other.facts] : []))]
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
    signInOnceEnded(error, "/bag")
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
    signInOnceEnded(error, "/bag")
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
  const as = await sessionHeaders()
  const answer =
    quantity === 0
      ? (await cart.deleteLineItem(cartId, lineId, query, as)).parent
      : (await cart.updateLineItem(cartId, lineId, { quantity }, query, as)).cart
  return toBag(StoreCart.parse(answer))
}

/** What Update my bag answers: the bag updated, with the phrase the status region says, or why not. */
export type BagUpdateState =
  | Readonly<{ ok: true; announcement: string }>
  | Readonly<{
      ok: false
      code: ErrorCode | "bag_changed" | "update_failed" | GuardCode
      message: string
    }>
  | null

const UPDATE_FAILED = "We couldn't update your bag just now. Try again in a moment."

type UpdateFailureCode = Extract<NonNullable<BagUpdateState>, { ok: false }>["code"]

const updateRefused = (code: UpdateFailureCode, message: string): BagUpdateState => ({
  ok: false,
  code,
  message,
})

/**
 * Update my bag (ADR 0087): the changed bag's notice posts each changed line with the quantity its
 * fix sets, as the page worked them out from the stock, and each fix is written to the bag the
 * cookie names. A press before the page's scripts arrive is answered with the bag page loaded
 * again, as a line's press is (ADR 0085).
 */
export async function updateBag(
  _previous: BagUpdateState,
  formData: FormData
): Promise<BagUpdateState> {
  const answer = await applyFixes(formData)
  if (await isPlainFormPost()) redirect("/bag")
  return answer
}

/** The fixes a form posts: each line named once, with a quantity. Any other form is null. */
function fixesOf(formData: FormData): LineFix[] | null {
  const lines = formData.getAll("line").map(lineIdOf)
  const quantities = formData.getAll("quantity").map(askedQuantity)
  if (lines.length === 0 || quantities.length !== lines.length) return null
  if (lines.includes("") || new Set(lines).size !== lines.length) return null
  const fixes = lines.map((line, index) => ({ line, quantity: quantities[index] ?? null }))
  return fixes.every((fix): fix is LineFix => fix.quantity !== null) ? fixes : null
}

/** A fix found among the bag's own lines: the line it lowers, and the quantity it sets. */
type HeldFix = Readonly<{ line: BagLine; quantity: number }>

/**
 * Writes the fixes one at a time, in the order the lines stand, since each changes the one cart.
 * Each fix must lower a line the bag still holds, so a form names no more fixes than the bag has
 * lines; a bag that no longer matches the page is drawn as it is, and nothing is written. Medusa's
 * address gets the bag's own line ids. Medusa's own check is the stock rule, as for a line's
 * press: a lowering it refuses means fewer are left than the page knew, so the bag has changed
 * again.
 */
async function applyFixes(formData: FormData): Promise<BagUpdateState> {
  const fixes = fixesOf(formData)
  if (!fixes) return updateRefused("update_failed", UPDATE_FAILED)

  let bag: Bag | null
  try {
    bag = await readBag()
  } catch (error) {
    unstable_rethrow(error)
    signInOnceEnded(error, "/bag")
    // Nothing was written, so the page stays, as for a line's press.
    reportFailure("bag_update_failed", error)
    return updateRefused("update_failed", UPDATE_FAILED)
  }
  const held = fixes.map((fix) => ({ line: lineOf(bag, fix.line), quantity: fix.quantity }))
  const lowers = (fix: (typeof held)[number]): fix is HeldFix =>
    fix.line !== undefined && fix.quantity < fix.line.quantity
  if (!bag || !held.every(lowers)) {
    // Another tab changed the bag, or it was checked out: draw it as it is.
    refresh()
    return updateRefused("bag_changed", BAG_CHANGED)
  }

  try {
    let updated = bag
    for (const fix of held) updated = await writeLine(bag.id, fix.line.id, fix.quantity)
    return { ok: true, announcement: updatedAnnouncement(updated) }
  } catch (error) {
    unstable_rethrow(error)
    signInOnceEnded(error, "/bag")
    const code = refusalCode(error)
    if (code === "insufficient_inventory") return updateRefused("bag_changed", BAG_CHANGED)
    if (code) return updateRefused(code, customerMessage(code))
    reportFailure("bag_update_failed", error)
    return updateRefused("update_failed", UPDATE_FAILED)
  } finally {
    // Some fixes may have gone through before one failed: draw the bag, and what is left to fix.
    refresh()
  }
}
