import { formatINR, toPaise, type Paise } from "@artisankatha/shared"
import { z } from "zod"

import { pieces } from "@/lib/copy"
import { statesCount, type Available, type PieceDetail } from "@/lib/piece"

/** One line of the bag: a piece, how many of it, and what Medusa charges for them. */
export type BagLine = Readonly<{
  id: string
  variantId: string | null
  handle: string | null
  title: string
  quantity: number
  unitPrice: Paise
  total: Paise
}>

/** The shopper's bag: the open cart's id, its lines, how many pieces they hold, and their sum. */
export type Bag = Readonly<{
  id: string
  lines: readonly BagLine[]
  count: number
  subtotal: Paise
}>

/** One line of a Store API cart. Medusa's amounts are in rupees. */
const StoreLine = z.object({
  id: z.string(),
  variant_id: z.string().nullish(),
  product_handle: z.string().nullish(),
  product_title: z.string().nullish(),
  title: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  total: z.number().optional(),
})

type StoreLine = z.infer<typeof StoreLine>

/** The part of a Store API cart that a bag is made from. A read drops every other field. */
export const StoreCart = z.object({
  id: z.string(),
  item_total: z.number(),
  items: z.array(StoreLine).nullish(),
})

type StoreCart = z.infer<typeof StoreCart>

// A Medusa cart's id: "cart_" and 26 capital letters and digits.
const CART_ID = /^cart_[0-9A-Z]{26}$/

/** Whether a text from a cookie can be a cart's id. */
export function isCartId(text: string): boolean {
  return CART_ID.test(text)
}

/** The cart cookie for a site's address: its name, and the flags a browser keeps it under. */
export function cartCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_cart" : "ak_cart",
    options: {
      httpOnly: true,
      sameSite: "lax",
      secure: https,
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    },
  } as const
}

/** A line's total in rupees. Medusa sends it only when the read asks for `items.total`. */
function totalOf(line: StoreLine): number {
  if (line.total === undefined) throw new Error("The cart's read must ask for items.total.")
  return line.total
}

// Medusa promises no order for a cart's lines, and a change can move one. A line's id begins
// with the moment the line was made, so the ids give the order in which the pieces were added.
const byId = (a: StoreLine, b: StoreLine) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Turns a cart from the Store API into a bag. Medusa has done the sums, and the bag keeps them. */
export function toBag(cart: StoreCart): Bag {
  const lines = (cart.items ?? []).toSorted(byId).map((item) => ({
    id: item.id,
    variantId: item.variant_id ?? null,
    handle: item.product_handle ?? null,
    title: item.product_title ?? item.title,
    quantity: item.quantity,
    unitPrice: toPaise(item.unit_price),
    total: toPaise(totalOf(item)),
  }))
  const count = lines.reduce((sum, line) => sum + line.quantity, 0)
  return { id: cart.id, lines, count, subtotal: toPaise(cart.item_total) }
}

/** How many of one variant the bag holds. */
export function quantityIn(bag: Bag | null, variantId: string): number {
  const line = bag?.lines.find((candidate) => candidate.variantId === variantId)
  return line?.quantity ?? 0
}

/**
 * Whether the bag holds every piece of a variant that the stall can sell now, which turns Add to
 * bag into View bag. A piece the stall doesn't count has no such number. A piece it has none of
 * keeps Add to bag, whose press shows the stall's refusal, until the stock line says Sold out
 * (slice 27).
 */
export function holdsAllAvailable(
  bag: Bag | null,
  variantId: string,
  available: Available
): boolean {
  if (available === null || available === 0) return false
  return quantityIn(bag, variantId) >= available
}

/** The most of one piece that a line of the bag holds. */
export const MAX_QUANTITY = 10

/** What a bag says at its stop of ten, on the buy row and in Add to bag's refusal. */
export const MOST_IN_A_BAG = `A bag takes ${MAX_QUANTITY} of a piece at most`

/** What stands beside a quantity at its stop when the stall's stock is what stops it. */
const NO_MORE = "No more available"

/** The buy row's quantity: the most one add takes, the words beside the stepper, and at its stop. */
export type QuantityChoice = Readonly<{ max: number; note: string | null; limit: string }>

/**
 * The quantity a piece's page offers before Add to bag, as in the old store (ADR 0078): only when
 * two or more can go in, up to what the stall can sell less what the bag holds, and never past the
 * ten a line takes. Beside the buttons nothing while the bag holds none, since the stock line gives
 * the count. Once the bag holds some, why the stop is lower, with how many more while the stock
 * line states the count. At the stop, the words say why it stops. A piece the stall doesn't count
 * goes in one press at a time.
 */
export function quantityChoice(
  bag: Bag | null,
  variantId: string,
  available: Available
): QuantityChoice | null {
  if (available === null) return null
  const held = quantityIn(bag, variantId)
  const max = Math.min(available, MAX_QUANTITY) - held
  if (max < 2) return null
  const stop = available > MAX_QUANTITY ? MOST_IN_A_BAG : NO_MORE
  if (held === 0) return { max, note: null, limit: stop }
  const holds = `Your bag holds ${held}.`
  const limit = `${stop}. ${holds}`
  if (!statesCount(available)) return { max, note: holds, limit }
  return { max, note: `${max} more available. ${holds}`, limit }
}

/** What the bag drawer shows after an add, every word written on the server. */
export type DrawerView = Readonly<{
  /** The line just added, as the bag now holds it: "Quantity 2", and its total. */
  line: Readonly<{ title: string; quantity: string; price: string; photo: string | null }>
  /** "Bag subtotal, 3 pieces", beside the subtotal. */
  subtotalLabel: string
  subtotal: string
  /** The whole phrase the drawer's status region says once it has opened. */
  announcement: string
}>

/**
 * What the bag drawer says after an add, as in the old store (ADR 0079): the line of the piece just
 * added, with all the bag holds of it, and the bag's subtotal with its count. Only what confirms
 * the add, so nothing in it changes the bag. The old notes on free delivery and cash on delivery,
 * the piece's craft and place, its option and the pause notice wait for their slices.
 */
export function drawerView(piece: PieceDetail, bag: Bag): DrawerView {
  const line = bag.lines.find((candidate) => candidate.variantId === piece.variantId)
  if (!line) throw new Error("The bag holds no line for the piece just added.")
  const subtotal = formatINR(bag.subtotal)
  return {
    line: {
      title: piece.title,
      quantity: `Quantity ${line.quantity}`,
      price: formatINR(line.total),
      photo: piece.photo,
    },
    subtotalLabel: `Bag subtotal, ${pieces(bag.count)}`,
    subtotal,
    announcement: `Added. Subtotal ${subtotal}.`,
  }
}

/** The line of this bag that a form names. The form's text only picks one of the bag's own lines. */
export function lineOf(bag: Bag | null, id: FormDataEntryValue | null): BagLine | undefined {
  return bag?.lines.find((line) => line.id === id)
}

/** The quantity a form asks for: a whole number from 0 to the most a line holds, or null. */
export function askedQuantity(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || !/^\d{1,2}$/.test(value)) return null
  const quantity = Number(value)
  return quantity <= MAX_QUANTITY ? quantity : null
}
