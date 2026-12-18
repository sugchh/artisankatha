import {
  BUSINESS,
  PAYMENT_HOLD_MINUTES,
  capitalise,
  codUpTo,
  countInWords,
  customerMessage,
  formatINR,
  freeDeliveryFrom,
  freePickupWithin,
  listInWords,
  optionLine,
  pieceNoun,
  pieces,
  toPaise,
  type CodOfferVerdict,
  type Paise,
} from "@artisankatha/shared"
import { z } from "zod"

import { minutesNoun } from "@/lib/copy"
import { bagCashOffer, cashNote } from "@/lib/cash"
import { freeDelivery, orderTotal, type Delivery, type FreeDelivery } from "@/lib/delivery"
import {
  RESERVED,
  isMadeToOrder,
  statesCount,
  stockLine,
  type Available,
  type LiveAvailability,
  type LiveStock,
  type PieceDetail,
  type PieceFacts,
  type StockLine,
} from "@/lib/piece"
import { madeToOrderTag, policySentences } from "@/lib/product"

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
 * bag into View bag. A piece the stall doesn't count has no such number, and a piece it has none
 * of shows no buy row, since its stock line says Sold out.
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

/** Why a quantity stops: the stall's stock, or the ten a line takes when the stall has more. */
function stopWords(available: Available): string {
  return available !== null && available <= MAX_QUANTITY ? NO_MORE : MOST_IN_A_BAG
}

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
  const stop = stopWords(available)
  if (held === 0) return { max, note: null, limit: stop }
  const holds = `Your bag holds ${held}.`
  const limit = `${stop}. ${holds}`
  if (!statesCount(available)) return { max, note: holds, limit }
  return { max, note: `${max} more available. ${holds}`, limit }
}

/**
 * What a piece's buy row offers for one variant: Add to bag or View bag, and how many go in; or,
 * while other shoppers are paying for its last pieces, Add to bag turned off (ADR 0137).
 */
export type BuyRow =
  | Readonly<{
      kind: "add"
      /** The bag holds every piece of the variant the stall can sell now: the row says View bag. */
      holdsAll: boolean
      /** The quantity before Add to bag, or null where one press adds one. */
      choice: QuantityChoice | null
      /** A made-to-order piece goes in one at a time: the row states "Quantity 1". */
      oneAtATime: boolean
    }>
  | Readonly<{ kind: "reserved" }>

/**
 * A variant's buy row, from its state at this request: none at nought, as the old store's page has
 * none for a sold variant (ADR 0077), and one turned off while other shoppers' holds take its last
 * pieces, as the old store's has (ADR 0137). A read that failed counts nothing and hides nothing,
 * so the row keeps Add to bag, one press at a time, and the stall decides at the press. A
 * made-to-order piece goes in one at a time, its days being for one: once the bag holds it, the
 * row says View bag.
 */
export function buyRow(
  bag: Bag | null,
  variantId: string,
  nature: PieceFacts["stock_nature"],
  stock: LiveStock
): BuyRow | null {
  const live = stock.get(variantId)
  if (live?.state === "temporarily_reserved") return { kind: "reserved" }
  const available = live?.available_quantity ?? null
  if (available === 0) return null
  const oneAtATime = isMadeToOrder(nature)
  return {
    kind: "add",
    holdsAll: oneAtATime
      ? quantityIn(bag, variantId) >= 1
      : holdsAllAvailable(bag, variantId, available),
    choice: oneAtATime ? null : quantityChoice(bag, variantId, available),
    oneAtATime,
  }
}

/** What the bag drawer shows after an add, every word written on the server. */
export type DrawerView = Readonly<{
  /** The line just added, as the bag now holds it: its option, "Quantity 2", and its total. */
  line: Readonly<{
    title: string
    /** The chosen option of a piece with more than one variant: "Blouse piece: Not included". */
    option: string | null
    /** The piece's craft and district: "Sabai, Jhargram". */
    craftLine: string
    quantity: string
    price: string
    photo: string | null
  }>
  /** "Bag subtotal, 3 pieces", beside the subtotal. */
  subtotalLabel: string
  subtotal: string
  /** Its notes on free delivery and cash on delivery, or none while Medusa offers no delivery. */
  notes: DrawerNotes | null
  /** The pause notice over its turned-off Checkout, or null while ordering is open. */
  pauseNotice: string | null
  /** The whole phrase the drawer's status region says once it has opened. */
  announcement: string
}>

/**
 * The drawer's two notes: what the bag needs for free delivery, or that it has it, or nothing
 * when it is never free; whether cash on delivery is offered; and the sheet's one line of both,
 * "Free delivery. Cash on delivery is available for this bag."
 */
export type DrawerNotes = Readonly<{ free: FreeDelivery | null; cash: string; line: string }>

/**
 * The drawer's notes, from how Medusa delivers the bag (ADR 0084) and from the facts of every
 * piece in it, since one that takes no cash takes it off the whole bag (ADR 0114).
 */
function drawerNotes(
  subtotal: Paise,
  delivery: Delivery,
  facts: readonly PieceFacts[]
): DrawerNotes {
  const free = freeDelivery(subtotal, delivery)
  const cash = cashNote(orderTotal(subtotal, delivery.fee), facts)
  // The sheet's line says free delivery in two words once the bag has it.
  const short = free && (free.met ? "Free delivery." : free.text)
  return { free, cash, line: short ? `${short} ${cash}` : cash }
}

/**
 * What the bag drawer says after an add, as in the old store (ADR 0079): the line of the piece just
 * added, with all the bag holds of it, the bag's subtotal with its count, and its two notes, from
 * how Medusa delivers the bag (ADR 0084), and the cash note over `bagFacts`, the facts of every
 * piece in the bag, the one just added among them (ADR 0114). The line names the chosen option of
 * a piece with more than one variant, as the old store's does. Only what confirms the add, so
 * nothing in it changes the bag. While Medusa offers no way to deliver, what the order comes to
 * isn't known, so it says no note. While ordering is paused it carries the pause notice (ADR 0126).
 */
export function drawerView(
  piece: PieceDetail,
  variantId: string,
  bag: Bag,
  delivery: Delivery | null,
  bagFacts: readonly PieceFacts[],
  pauseNotice: string | null = null
): DrawerView {
  const line = bag.lines.find((candidate) => candidate.variantId === variantId)
  const variant = piece.variants.find((candidate) => candidate.id === variantId)
  if (!line || !variant) throw new Error("The bag holds no line for the piece just added.")
  const subtotal = formatINR(bag.subtotal)
  return {
    line: {
      title: piece.title,
      option: optionLine(piece, variant),
      craftLine: piece.craftLine,
      quantity: `Quantity ${line.quantity}`,
      price: formatINR(line.total),
      photo: piece.photo?.url ?? null,
    },
    subtotalLabel: `Bag subtotal, ${pieces(bag.count)}`,
    subtotal,
    notes: delivery && drawerNotes(bag.subtotal, delivery, bagFacts),
    pauseNotice,
    announcement: `Added. Subtotal ${subtotal}.`,
  }
}

/** A bag line's minus and plus: the quantity each press asks for, null at its stop, and its words. */
type LineStepper = Readonly<{ down: number | null; up: number | null; note: string | null }>

/**
 * What changed about a line, in a notice: a warning while other shoppers are paying for its last
 * pieces, since it may come back, else information. Its lead in bold, then what follows it.
 */
export type LineNotice = Readonly<{ kind: "info" | "warning"; lead: string; rest: string | null }>

/** What the bag page shows for one line, every word written on the server. */
export type LineView = Readonly<{
  id: string
  /** The piece's variant, or null once it has gone: Undo's line is found by it, under a new id. */
  variant: string | null
  title: string
  /** The chosen option of a piece with more than one variant: "Blouse piece: Not included". */
  option: string | null
  /**
   * The piece's craft and district, then what the buyer receives: "Sabai, Jhargram. One basket with
   * lid." Null for a line whose piece has gone or couldn't be read.
   */
  about: string | null
  /** The way back to the piece and its chosen option, or null for a piece the store no longer shows. */
  href: string | null
  photo: string | null
  /** Medusa's sum for the line, and "₹950 each" beside more than one piece. */
  price: string
  each: string | null
  quantity: number
  /** The stock line's mark and words, while the line can be bought as it stands. */
  stock: StockLine | null
  /** Its fact tags: a made-to-order piece's days. */
  tags: readonly string[]
  /**
   * How long it can be returned, or that it can't be and why; null for a piece that isn't known.
   */
  returns: string | null
  /** Its piece's facts, or null for a line whose piece has gone or couldn't be read. */
  facts: PieceFacts | null
  /** Null where there is nothing to step: the line then shows "Quantity 2" in words. */
  stepper: LineStepper | null
  /** What changed, while the line can't be bought as it stands. */
  notice: LineNotice | null
  /**
   * The quantity Update my bag sets the line to while it can't be bought as it stands: what is
   * left, or nought, which removes it.
   */
  fix: number | null
}>

/** Information that a line changed, in one bold sentence. */
const changed = (lead: string): LineNotice => ({ kind: "info", lead, rest: null })

/**
 * The warning on a line whose last pieces other shoppers are paying for: the stock line's words,
 * closed, then the shared sentence and what Update my bag does to the line, said before the press.
 */
const RESERVED_NOTICE: LineNotice = {
  kind: "warning",
  lead: `${RESERVED.lead}.`,
  rest: `${RESERVED.rest} Update my bag takes it out.`,
}

/**
 * A line's stock line, stepper, notice and fix for what the stall can sell now, as in the old
 * store: a piece another shopper is paying for, a piece that sold, and a quantity above what is
 * left, each say what changed in place of the stock line, and stay in the list with the quantity
 * Update my bag sets them to (ADR 0087): what is left, or nought for a piece that can't be bought
 * now. Minus then asks for what is left in one press, since Medusa refuses any quantity above the
 * stock. Otherwise the stepper stops at one, at the stock, and at the ten a line takes (ADR 0078),
 * with how many more beside it while the stock line states the count.
 */
function lineState(
  quantity: number,
  live: LiveAvailability | null,
  nature: PieceFacts["stock_nature"]
): Pick<LineView, "stock" | "stepper" | "notice" | "fix"> {
  if (live?.state === "temporarily_reserved") {
    return { stock: null, stepper: null, notice: RESERVED_NOTICE, fix: 0 }
  }
  const available = live?.available_quantity ?? null
  if (available === 0) {
    return {
      stock: null,
      stepper: null,
      notice: changed("Sold while it waited in your bag."),
      fix: 0,
    }
  }
  if (available !== null && quantity > available) {
    return {
      stock: null,
      stepper: { down: available, up: null, note: null },
      notice: changed(`Only ${available} left now.`),
      fix: available,
    }
  }
  const stock = stockLine(available, nature)
  // A made-to-order piece keeps the quantity it went in at: its days are for that many.
  if (isMadeToOrder(nature)) {
    return { stock, stepper: null, notice: null, fix: null }
  }
  const most = Math.min(available ?? MAX_QUANTITY, MAX_QUANTITY)
  if (most <= 1) return { stock, stepper: null, notice: null, fix: null }
  const down = quantity > 1 ? quantity - 1 : null
  const up = quantity < most ? quantity + 1 : null
  if (up === null) {
    return { stock, stepper: { down, up, note: stopWords(available) }, notice: null, fix: null }
  }
  const note =
    available !== null && statesCount(available) ? `${available - quantity} more available` : null
  return { stock, stepper: { down, up, note }, notice: null, fix: null }
}

/** A piece's read that failed: the line keeps the cart's own words, with no photograph. */
export const UNREAD = "unread" as const

/**
 * One line as the bag page shows it (ADR 0083): its name, chosen option, way back and photograph
 * from the piece's cached read, its facts' tag and returns (ADR 0114), and its stock line, stepper
 * and notice from the variant's state now, or null where nothing was read of it (ADR 0137). A
 * piece the store no longer shows, or one that no longer has the line's variant, keeps the line
 * under the cart's own words, with only Remove, and Update my bag takes it out. A piece whose read
 * failed keeps the cart's own words too, but nothing says it has gone.
 */
export function lineView(
  line: BagLine,
  piece: PieceDetail | null | typeof UNREAD,
  live: LiveAvailability | null
): LineView {
  const base = {
    id: line.id,
    variant: line.variantId,
    price: formatINR(line.total),
    quantity: line.quantity,
  }
  const each = line.quantity > 1 ? `${formatINR(line.unitPrice)} each` : null
  if (piece === UNREAD) {
    // A piece whose read failed reads as a small batch, the stock line every piece had before its
    // facts: a count, In stock or Sold out.
    return {
      ...base,
      title: line.title,
      option: null,
      about: null,
      href: line.handle && `/products/${line.handle}`,
      photo: null,
      each,
      tags: [],
      returns: null,
      facts: null,
      ...lineState(line.quantity, live, "small_batch"),
    }
  }
  const variant = piece?.variants.find((candidate) => candidate.id === line.variantId)
  if (!piece || !variant) {
    return {
      ...base,
      title: line.title,
      option: null,
      about: null,
      href: null,
      photo: null,
      each: null,
      stock: null,
      tags: [],
      returns: null,
      facts: null,
      stepper: null,
      notice: changed("No longer available."),
      fix: 0,
    }
  }
  const { facts } = piece
  // A piece with more than one variant: its way back opens the page on the line's own variant.
  const several = piece.variants.length > 1
  return {
    ...base,
    title: piece.title,
    option: optionLine(piece, variant),
    about: piece.about,
    href: `/products/${piece.handle}${several ? `?variant=${variant.id}` : ""}`,
    photo: piece.photo?.url ?? null,
    each,
    tags: isMadeToOrder(facts.stock_nature) ? [madeToOrderTag(facts)] : [],
    // A piece that can't be bought now has no return to promise: its notice says what there is to
    // say.
    returns: live?.available_quantity === 0 ? null : policySentences(facts).returns,
    facts,
    ...lineState(line.quantity, live, facts.stock_nature),
  }
}

/** One line's fix, as Update my bag posts it: the line, and the quantity it is set to. */
export type LineFix = Readonly<{ line: string; quantity: number }>

/** The changed bag's notice above the lines: what changed, said once, and every line's fix. */
export type BagChange = Readonly<{ lead: string; rest: string; fixes: readonly LineFix[] }>

/**
 * The changed bag's notice (ADR 0087), or null while every line can be bought as it stands: how
 * many pieces changed, in words, as a sentence starts; what to do; and each changed line's fix.
 * Nothing changes the bag here: the shopper's press of Update my bag posts the fixes.
 */
export function bagChange(lines: readonly LineView[]): BagChange | null {
  const fixes = lines.flatMap((line) =>
    line.fix === null ? [] : [{ line: line.id, quantity: line.fix }]
  )
  if (fixes.length === 0) return null
  const count = fixes.length
  const word = countInWords(count)
  const has = count === 1 ? "has" : "have"
  return {
    lead: `${capitalise(word)} ${pieceNoun(count)} ${has} changed.`,
    rest: "Update your bag to carry on to checkout.",
    fixes,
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

/** What Undo posts to put a removed line back: its piece, its variant and how many it held. */
export type UndoPayload = Readonly<{ handle: string; variant: string; quantity: number }>

/**
 * A removed line, in words the server writes: "Removed …." for the toast, what Undo adds back, and
 * what the toast says when the stall can't take the piece back.
 */
export type RemovedView = Readonly<{ message: string; undo: UndoPayload | null; refused: string }>

/**
 * A removed line's words, under the cart's own title. A line whose piece Medusa no longer names
 * has no Undo, since the add couldn't read the piece back. Medusa's stock refusal doesn't say
 * whether the piece sold or has fewer left than the line held, so `refused` says what is true of
 * both.
 */
export function removedView(line: BagLine): RemovedView {
  return {
    message: `Removed ${line.title}.`,
    undo:
      line.handle && line.variantId
        ? { handle: line.handle, variant: line.variantId, quantity: line.quantity }
        : null,
    refused: `We don't have enough of ${line.title} left to put it back.`,
  }
}

/** The phrase the status region says after Update my bag: the bag's new sum, or that it's empty. */
export function updatedAnnouncement(bag: Bag): string {
  return bag.count === 0
    ? "Your bag is updated. It's empty now."
    : `Your bag is updated. Subtotal ${formatINR(bag.subtotal)}.`
}

/** The phrase the status region says after a quantity changes: the quantity, then the bag's sum. */
export function quantityAnnouncement(bag: Bag, quantity: number): string {
  return `Quantity ${quantity}. Subtotal ${formatINR(bag.subtotal)}.`
}

/**
 * The card's line under its title, "Cash on delivery isn't offered for this bag", for the switch
 * and the limit. Checkout says the shared refusal's words, which would repeat the title here.
 */
const CASH_CARD_LINES: Partial<
  Record<Extract<CodOfferVerdict, { eligible: false }>["reason"], string>
> = {
  cod_disabled: "Pay online for now.",
  order_over_limit: `It's for orders up to ${formatINR(BUSINESS.cod.max_order_paise)}.`,
}

/**
 * Why cash on delivery isn't offered for the bag: the summary's card. It asks the shared rule, as
 * the drawer does, over what the order comes to and every line's facts (ADR 0114). The pieces that
 * take no cash are named, made to order or not; the switch and the limit have a line of their
 * own. Null while cash is offered.
 */
export function cashRefusal(lines: readonly LineView[], total: Paise): string | null {
  const read = lines.flatMap((line) =>
    line.facts ? [{ title: line.title, facts: line.facts }] : []
  )
  const offer = bagCashOffer(
    total,
    read.map(({ facts }) => facts)
  )
  if (offer.eligible) return null
  if (offer.reason !== "piece_not_eligible") {
    return CASH_CARD_LINES[offer.reason] ?? customerMessage(offer.reason)
  }
  const refused = read.filter(({ facts }) => !facts.cod_eligible)
  const names = listInWords(refused.map(({ title }) => title))
  const made = refused.every(({ facts }) => isMadeToOrder(facts.stock_nature))
  const verb = refused.length === 1 ? "is" : "are"
  const what = made ? `${verb} made to order and can't` : "can't"
  return `${names} ${what} be paid for on delivery, so this order needs paying online.`
}

/** The free pickup of a changed mind, while the business record charges nothing for it. */
const PICKUP_PROMISE = freePickupWithin(BUSINESS.returns)

/**
 * The stall's promises under the bag's summary, as ticks: free delivery from the sum Medusa's way to
 * deliver sets, while it sets one (ADR 0084); cash on delivery up to the record's limit, while the
 * record offers it and no card above says this bag can't have it; and the free pickup.
 */
export function bagPromises(delivery: Delivery | null, cashOffered: boolean): string[] {
  const freeFrom = delivery?.freeFrom ?? null
  return [
    ...(freeFrom === null
      ? []
      : [freeDeliveryFrom({ ...BUSINESS.shipping, free_threshold_paise: freeFrom })]),
    ...(BUSINESS.cod.enabled && cashOffered ? [codUpTo(BUSINESS.cod)] : []),
    ...(PICKUP_PROMISE ? [PICKUP_PROMISE] : []),
  ]
}

/**
 * The note under the bag's Checkout: what a bag doesn't do, and what pressing Pay does for as long
 * as the payment takes (ADR 0137).
 */
export const HOLD_NOTE = `Adding a piece to your bag doesn't hold it. We hold your pieces for ${PAYMENT_HOLD_MINUTES} ${minutesNoun(PAYMENT_HOLD_MINUTES)} while you pay.`
