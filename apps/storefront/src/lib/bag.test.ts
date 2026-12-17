import { toPaise } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import type { Delivery } from "@/lib/delivery"
import type { LiveAvailability, PieceDetail } from "@/lib/piece"

import {
  HOLD_NOTE,
  askedQuantity,
  bagChange,
  bagPromises,
  buyRow,
  cashRefusal,
  cartCookie,
  drawerView,
  holdsAllAvailable,
  isCartId,
  lineOf,
  lineView,
  quantityChoice,
  UNREAD,
  quantityIn,
  toBag,
} from "./bag"

/** A one-variant piece's one option value, as Medusa names it. */
const STANDARD = [{ title: "Variant", value: "Standard" }]

/**
 * A variant as the availability route answers it from a count: in stock while some are left, sold
 * out at none; no read at all for null, as for a variant nothing caps (ADR 0137).
 */
const counted = (available: number | null): LiveAvailability | null =>
  available === null
    ? null
    : { state: available > 0 ? "in_stock" : "sold_out", available_quantity: available }

/** A variant whose last pieces other shoppers are paying for. */
const RESERVED: LiveAvailability = { state: "temporarily_reserved", available_quantity: 0 }

describe("cartCookie", () => {
  it("is hidden from scripts, stays on this site and lasts 30 days", () => {
    expect(cartCookie("http://localhost:3000")).toEqual({
      name: "ak_cart",
      options: { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 2_592_000 },
    })
  })

  it("is Secure, under the __Host- prefix, on an https site", () => {
    const { name, options } = cartCookie("https://store.example")

    expect(name).toBe("__Host-ak_cart")
    expect(options.secure).toBe(true)
  })
})

describe("isCartId", () => {
  it("accepts cart_ and 26 capital letters and digits", () => {
    expect(isCartId("cart_01M84DCD36KQSBFDTZR5EG12YV")).toBe(true)
  })

  it.each(["", "cart_", "cart_01m84dcd36kqsbfdtzr5eg12yv", "../products", "cart_1/line-items"])(
    "refuses %j",
    (text) => {
      expect(isCartId(text)).toBe(false)
    }
  )
})

describe("toBag", () => {
  const diary = { id: "cali_01", title: "A diary", quantity: 1, unit_price: 750, total: 750 }
  const horse = {
    id: "cali_02",
    variant_id: "variant_02",
    product_handle: "dokra-horse",
    product_title: "Dokra horse",
    title: "Default variant",
    quantity: 2,
    unit_price: 5200,
    total: 10400,
  }
  const cart = { id: "cart_01", item_total: 11150, items: [diary, horse] }

  it("keeps the cart's id, and says how many of a variant the bag holds", () => {
    const bag = toBag(cart)

    expect(bag.id).toBe("cart_01")
    expect(quantityIn(bag, "variant_02")).toBe(2)
    expect(quantityIn(bag, "variant_03")).toBe(0)
    expect(quantityIn(null, "variant_02")).toBe(0)
  })

  it("refuses a line that came without its total", () => {
    const line = { id: "cali_01", title: "A diary", quantity: 1, unit_price: 750 }

    expect(() => toBag({ id: "cart_01", item_total: 750, items: [line] })).toThrow("items.total")
  })

  it("names each line, and keeps Medusa's sums in paise", () => {
    const bag = toBag(cart)

    expect(bag.lines.map((line) => line.title)).toEqual(["A diary", "Dokra horse"])
    expect(bag.lines.map((line) => line.total)).toEqual([75_000, 1_040_000])
    expect(bag.lines[1]).toMatchObject({ handle: "dokra-horse", unitPrice: 520_000 })
    expect(bag.count).toBe(3)
    expect(bag.subtotal).toBe(1_115_000)
  })
})

describe("a press on a line's form", () => {
  // Medusa promises no order for a cart's lines. Here the line that was added second comes first.
  const basket = { id: "cali_02", title: "A basket", quantity: 1, unit_price: 750, total: 750 }
  const diary = { id: "cali_01", title: "A diary", quantity: 1, unit_price: 750, total: 750 }
  const bag = toBag({ id: "cart_01", item_total: 1500, items: [basket, diary] })

  it("finds each line where it was, in the order the pieces were added", () => {
    expect(bag.lines.map((held) => held.id)).toEqual(["cali_01", "cali_02"])
  })

  it("picks one of the bag's own lines, and no other", () => {
    expect(lineOf(bag, "cali_02")?.title).toBe("A basket")
    expect(lineOf(bag, "cali_03")).toBeUndefined()
    expect(lineOf(bag, "../../customers/me")).toBeUndefined()
    expect(lineOf(null, "cali_01")).toBeUndefined()
  })

  it("asks for a whole number from 0 to 10", () => {
    expect(["0", "1", "10"].map(askedQuantity)).toEqual([0, 1, 10])
  })

  it.each(["", "11", "-1", "1.5", "1e1", " 2", "two", null])("refuses the quantity %j", (text) => {
    expect(askedQuantity(text)).toBeNull()
  })
})

/** A bag holding these lines of a diary, in this order. */
const bagOf = (...items: Readonly<{ variant_id: string; quantity: number }>[]) =>
  toBag({
    id: "cart_01",
    item_total: 0,
    items: items.map((item, index) => ({
      id: `cali_0${index + 1}`,
      title: "A diary",
      unit_price: 750,
      total: 750 * item.quantity,
      ...item,
    })),
  })

describe("holdsAllAvailable", () => {
  // The old bag.test.ts's cases. The old store reads a variant's state from an availability route
  // of its own, and this one reads Medusa's Store API count (ADR 0076, ADR 0114): a case gives the
  // count alone, and the old made-to-order piece is one the stall doesn't count.
  it("is true once the bag holds every piece that can be bought now", () => {
    const bag = bagOf({ variant_id: "variant_1", quantity: 1 })
    expect(holdsAllAvailable(bag, "variant_1", 1)).toBe(true)
    expect(holdsAllAvailable(bag, "variant_1", 3)).toBe(false)
  })

  it("is false without a bag, with an empty bag and for a piece the bag does not hold", () => {
    expect(holdsAllAvailable(null, "variant_1", 1)).toBe(false)
    expect(holdsAllAvailable(bagOf(), "variant_1", 1)).toBe(false)
    expect(holdsAllAvailable(bagOf({ variant_id: "variant_2", quantity: 1 }), "variant_1", 1)).toBe(
      false
    )
  })

  it("never caps a piece the stall doesn't count", () => {
    const bag = bagOf({ variant_id: "variant_1", quantity: 4 })
    expect(holdsAllAvailable(bag, "variant_1", null)).toBe(false)
  })

  it("is false for a piece the stall has none of, so the press shows the stall's refusal", () => {
    expect(holdsAllAvailable(null, "variant_1", 0)).toBe(false)
    expect(holdsAllAvailable(bagOf({ variant_id: "variant_1", quantity: 2 }), "variant_1", 0)).toBe(
      false
    )
  })
})

describe("quantityChoice", () => {
  // The old bag.test.ts's cases, with Medusa's count in place of the old availability route's
  // state, as for holdsAllAvailable. The old store has no stop of ten for a line, so its case of
  // twelve on sale stops at ten here, and says why (ADR 0078).
  it("offers every piece on sale when the bag holds none, with no count beside it, which the stock line gives, and says when the choice reaches it", () => {
    const choice = { max: 3, note: null, limit: "No more available" }
    expect(quantityChoice(null, "variant_1", 3)).toEqual(choice)
    expect(quantityChoice(bagOf(), "variant_1", 3)).toEqual(choice)
  })

  it("caps at what is available less what the bag holds, and says why", () => {
    const bag = bagOf({ variant_id: "variant_1", quantity: 1 })
    expect(quantityChoice(bag, "variant_1", 3)).toEqual({
      max: 2,
      note: "2 more available. Your bag holds 1.",
      limit: "No more available. Your bag holds 1.",
    })
  })

  it("states how many more only while the stock line states the count", () => {
    expect(quantityChoice(bagOf({ variant_id: "variant_1", quantity: 2 }), "variant_1", 8)).toEqual(
      {
        max: 6,
        note: "Your bag holds 2.",
        limit: "No more available. Your bag holds 2.",
      }
    )
    const one = bagOf({ variant_id: "variant_1", quantity: 1 })
    expect(quantityChoice(one, "variant_1", 5)).toEqual({
      max: 4,
      note: "4 more available. Your bag holds 1.",
      limit: "No more available. Your bag holds 1.",
    })
  })

  it("stops at the ten a line takes, and says a bag takes ten, when the stall has more", () => {
    expect(quantityChoice(null, "variant_1", 12)).toEqual({
      max: 10,
      note: null,
      limit: "A bag takes 10 of a piece at most",
    })
    expect(
      quantityChoice(bagOf({ variant_id: "variant_1", quantity: 2 }), "variant_1", 12)
    ).toEqual({
      max: 8,
      note: "Your bag holds 2.",
      limit: "A bag takes 10 of a piece at most. Your bag holds 2.",
    })
    // Ten on sale: the stall's stock and the line's stop are the same, and the stock is said.
    expect(quantityChoice(null, "variant_1", 10)?.limit).toBe("No more available")
  })

  it("offers no choice when one piece, or none, can be added", () => {
    expect(quantityChoice(null, "variant_1", 1)).toBeNull()
    expect(
      quantityChoice(bagOf({ variant_id: "variant_1", quantity: 2 }), "variant_1", 3)
    ).toBeNull()
    expect(
      quantityChoice(bagOf({ variant_id: "variant_1", quantity: 3 }), "variant_1", 3)
    ).toBeNull()
    expect(
      quantityChoice(bagOf({ variant_id: "variant_1", quantity: 9 }), "variant_1", 12)
    ).toBeNull()
  })

  it("offers none for a piece the stall doesn't count, or has none of", () => {
    expect(quantityChoice(null, "variant_1", null)).toBeNull()
    expect(quantityChoice(null, "variant_1", 0)).toBeNull()
  })
})

// The store's own cases for a piece's buy row (ADR 0114): its quantity, View bag, none at nought,
// and one turned off while other shoppers hold the last pieces, read from the variant's state at
// this request (ADR 0137).
describe("buyRow", () => {
  const live = (available: number) => new Map([["variant_1", counted(available)!]])

  it("offers a batch's quantity, and View bag once the bag holds what is available", () => {
    expect(buyRow(null, "variant_1", "small_batch", live(3))).toEqual({
      kind: "add",
      holdsAll: false,
      choice: { max: 3, note: null, limit: "No more available" },
      oneAtATime: false,
    })
    const held = bagOf({ variant_id: "variant_1", quantity: 3 })
    expect(buyRow(held, "variant_1", "small_batch", live(3))).toMatchObject({ holdsAll: true })
  })

  it("takes a made-to-order piece one at a time, and says View bag once the bag holds it", () => {
    expect(buyRow(null, "variant_1", "made_to_order", live(5))).toEqual({
      kind: "add",
      holdsAll: false,
      choice: null,
      oneAtATime: true,
    })
    const held = bagOf({ variant_id: "variant_1", quantity: 1 })
    expect(buyRow(held, "variant_1", "made_to_order", live(5))).toMatchObject({ holdsAll: true })
  })

  it("draws none at nought, and keeps Add to bag, one press at a time, when the count couldn't be read", () => {
    expect(buyRow(null, "variant_1", "small_batch", live(0))).toBeNull()
    expect(buyRow(null, "variant_1", "small_batch", new Map())).toEqual({
      kind: "add",
      holdsAll: false,
      choice: null,
      oneAtATime: false,
    })
  })

  it("turns the row off while other shoppers are paying for the last pieces, whatever the bag holds", () => {
    const reserved = new Map([["variant_1", RESERVED]])
    expect(buyRow(null, "variant_1", "small_batch", reserved)).toEqual({ kind: "reserved" })
    const held = bagOf({ variant_id: "variant_1", quantity: 1 })
    expect(buyRow(held, "variant_1", "one_of_a_kind", reserved)).toEqual({ kind: "reserved" })
  })
})

// The old drawerView cases (ADR 0079): the line, the subtotal with its count, the two notes, the
// announcement and the photograph. Its notes come from how Medusa delivers the bag (ADR 0084), not
// from the business record, and the cash note from every piece in the bag (ADR 0114). The pause
// notice waits for its slice (47).
describe("drawerView", () => {
  const diary: PieceDetail = {
    handle: "sky-blue-floral-diary",
    title: "Sky Blue Floral Diary",
    craftLine: "Kantha, Birbhum",
    about: "Kantha, Birbhum. One diary.",
    photo: { url: "https://media.localhost/diary-1.webp", alt: "The piece, seen whole" },
    description: null,
    variants: [{ id: "variant_01", options: STANDARD }],
    facts: {
      stock_nature: "small_batch",
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      cod_eligible: true,
      returnable: true,
    },
  }
  const line = (id: string, variant: string, quantity: number, price: number) => ({
    id,
    variant_id: variant,
    title: "Default variant",
    quantity,
    unit_price: price,
    total: price * quantity,
  })
  const horse = line("cali_01", "variant_02", 1, 5200)
  /** A bag of the diary alone, as many as asked, at this price each. */
  const diaries = (quantity: number, price = 750) =>
    toBag({
      id: "cart_01",
      item_total: price * quantity,
      items: [line("cali_02", "variant_01", quantity, price)],
    })
  /** Medusa's one way to deliver, as set-up-delivery makes it: ₹99, and nothing from ₹1,500. */
  const standard = (subtotal: number): Delivery => ({
    id: "so_1",
    name: "Standard delivery",
    fee: toPaise(subtotal >= 1500 ? 0 : 99),
    freeFrom: toPaise(1500),
  })

  it("writes the line just added as the bag holds it, the bag's subtotal with its count, the two notes and the announcement", () => {
    const bag = toBag({
      id: "cart_01",
      item_total: 6700,
      items: [horse, line("cali_02", "variant_01", 2, 750)],
    })
    expect(drawerView(diary, "variant_01", bag, standard(6700), [diary.facts])).toEqual({
      line: {
        title: "Sky Blue Floral Diary",
        option: null,
        craftLine: "Kantha, Birbhum",
        quantity: "Quantity 2",
        price: "₹1,500",
        photo: "https://media.localhost/diary-1.webp",
      },
      subtotalLabel: "Bag subtotal, 3 pieces",
      subtotal: "₹6,700",
      notes: {
        free: { text: "Your bag now gets free delivery.", met: true },
        // ₹6,700 is past the ₹5,000 that cash on delivery reaches.
        cash: "Cash on delivery isn't offered for this bag.",
        line: "Free delivery. Cash on delivery isn't offered for this bag.",
      },
      pauseNotice: null,
      announcement: "Added. Subtotal ₹6,700.",
    })
  })

  it("says cash on delivery is available for a bag within the limit, and what is left to free delivery", () => {
    expect(
      drawerView(diary, "variant_01", diaries(1, 1250), standard(1250), [diary.facts]).notes
    ).toEqual({
      free: { text: "Add ₹250 more for free delivery.", met: false },
      cash: "Cash on delivery is available for this bag.",
      line: "Add ₹250 more for free delivery. Cash on delivery is available for this bag.",
    })
  })

  it("asks the cash limit about what the order comes to, delivery included", () => {
    // ₹4,950 of pieces comes to ₹4,950 with free delivery: within ₹5,000.
    expect(
      drawerView(diary, "variant_01", diaries(1, 4950), standard(4950), [diary.facts]).notes?.cash
    ).toBe("Cash on delivery is available for this bag.")
    expect(
      drawerView(diary, "variant_01", diaries(1, 5001), standard(5001), [diary.facts]).notes?.cash
    ).toBe("Cash on delivery isn't offered for this bag.")
    // ₹4,950 of pieces with a ₹99 fee comes to ₹5,049: past it.
    const charged = { ...standard(4950), fee: toPaise(99) }
    expect(
      drawerView(diary, "variant_01", diaries(1, 4950), charged, [diary.facts]).notes?.cash
    ).toBe("Cash on delivery isn't offered for this bag.")
  })

  it("says only cash on delivery when Medusa never makes delivery free, and neither note when it offers no way to deliver", () => {
    const neverFree = { ...standard(750), freeFrom: null }
    expect(drawerView(diary, "variant_01", diaries(1), neverFree, [diary.facts]).notes).toEqual({
      free: null,
      cash: "Cash on delivery is available for this bag.",
      line: "Cash on delivery is available for this bag.",
    })
    expect(drawerView(diary, "variant_01", diaries(1), null, [diary.facts]).notes).toBeNull()
  })

  it("counts one piece as one, and shows no photograph for a piece without one", () => {
    const view = drawerView({ ...diary, photo: null }, "variant_01", diaries(1), standard(750), [
      diary.facts,
    ])
    expect(view.line.photo).toBeNull()
    expect(view.subtotalLabel).toBe("Bag subtotal, 1 piece")
  })

  it("takes cash off the drawer's note when another piece in the bag takes none", () => {
    const made = { ...diary.facts, stock_nature: "made_to_order", cod_eligible: false } as const
    expect(
      drawerView(diary, "variant_01", diaries(1), standard(750), [diary.facts, made]).notes?.cash
    ).toBe("Cash on delivery isn't offered for this bag.")
  })

  // The store's own case: the old drawer names the chosen option of a piece of more than one
  // variant.
  it("names the chosen option of a piece of more than one variant, and none for one of one", () => {
    const saree: PieceDetail = {
      ...diary,
      variants: [
        { id: "variant_ni", options: [{ title: "Blouse piece", value: "Not included" }] },
        { id: "variant_01", options: [{ title: "Blouse piece", value: "Included" }] },
      ],
    }
    expect(
      drawerView(saree, "variant_01", diaries(1), standard(750), [diary.facts]).line.option
    ).toBe("Blouse piece: Included")
    expect(
      drawerView(diary, "variant_01", diaries(1), standard(750), [diary.facts]).line.option
    ).toBeNull()
  })

  it("refuses a bag without the piece just added", () => {
    const bag = toBag({ id: "cart_01", item_total: 5200, items: [horse] })
    expect(() => drawerView(diary, "variant_01", bag, standard(5200), [diary.facts])).toThrow(
      "no line for the piece just added"
    )
  })
})

// The old store's bagView cases for a line, in this store's fields (ADR 0083), with what Update my
// bag sets the line to since lesson 83 (ADR 0087), and the facts and the returns since lesson 106
// (ADR 0114), and a piece another shopper is paying for (ADR 0137).
describe("lineView", () => {
  const basket: PieceDetail = {
    handle: "sabai-basket",
    title: "Sabai basket with lid",
    craftLine: "Sabai, Jhargram",
    about: "Sabai, Jhargram. One basket with lid.",
    photo: { url: "https://media.localhost/basket-1.webp", alt: "The piece, seen whole" },
    description: null,
    variants: [{ id: "variant_b", options: STANDARD }],
    facts: {
      stock_nature: "small_batch",
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      cod_eligible: true,
      returnable: true,
    },
  }
  const [two] = toBag({
    id: "cart_01",
    item_total: 2500,
    items: [
      {
        id: "cali_01",
        variant_id: "variant_b",
        product_handle: "sabai-basket",
        product_title: "Sabai basket",
        title: "Default variant",
        quantity: 2,
        unit_price: 1250,
        total: 2500,
      },
    ],
  }).lines
  if (!two) throw new Error("The fixture's bag holds a line.")
  const holding = (quantity: number) => ({ ...two, quantity, total: toPaise(1250 * quantity) })

  it("writes a line from its piece: name, way back, photograph, stock line, amount and stepper", () => {
    expect(lineView(two, basket, counted(3))).toEqual({
      id: "cali_01",
      // Its variant, by which the page finds the line Undo puts back.
      variant: "variant_b",
      // The piece's own name, not the words the cart kept when the line was made.
      title: "Sabai basket with lid",
      // A piece of one variant names no option, and its way back is its page.
      option: null,
      // Its craft and district, then what the buyer receives.
      about: "Sabai, Jhargram. One basket with lid.",
      href: "/products/sabai-basket",
      photo: "https://media.localhost/basket-1.webp",
      price: "₹2,500",
      // More than one piece: what each costs, so the amount needs no sum.
      each: "₹1,250 each",
      quantity: 2,
      // The stock line's mark and words, as the piece's page states them.
      stock: { mark: "last-few", lead: "3 left in this batch", rest: null },
      // A batch has no fact tag and takes returns; the bag's cash reads its facts.
      tags: [],
      returns: "Return it within 7 days of delivery and we'll pick it up free.",
      facts: basket.facts,
      // How many more the bag can take, beside the stepper.
      stepper: { down: 1, up: 3, note: "1 more available" },
      notice: null,
      // It can be bought as it stands, so Update my bag leaves it.
      fix: null,
    })
    expect(lineView(holding(1), basket, counted(3)).each).toBeNull()
  })

  it("stops the stepper at one, at what the stall has and at the ten a line takes", () => {
    const stepper = (quantity: number, available: number | null) =>
      lineView(holding(quantity), basket, counted(available)).stepper
    expect(stepper(1, 3)).toEqual({ down: null, up: 2, note: "2 more available" })
    // At the stop the words say why plus has stopped.
    expect(stepper(3, 3)).toEqual({ down: 2, up: null, note: "No more available" })
    // The last of a batch, one in the bag: nothing to step.
    expect(stepper(1, 1)).toBeNull()
    // Above five the stock line says In stock, so the stepper states no count either.
    expect(stepper(2, 12)).toEqual({ down: 1, up: 3, note: null })
    // Past the stall's stock, a line stops at ten (ADR 0078).
    expect(stepper(10, 12)).toEqual({
      down: 9,
      up: null,
      note: "A bag takes 10 of a piece at most",
    })
  })

  it("says a piece sold while it waited in the bag instead of dropping the line, and comes out on Update my bag", () => {
    expect(lineView(two, basket, counted(0))).toMatchObject({
      title: "Sabai basket with lid",
      quantity: 2,
      // The notice stands in for the stock line, and the line offers only Remove.
      stock: null,
      stepper: null,
      notice: { kind: "info", lead: "Sold while it waited in your bag.", rest: null },
      fix: 0,
      returns: null,
    })
  })

  // The old bagView case, in this store's lines (ADR 0137).
  it("says Temporarily reserved with its explanation, in a warning, offers only Remove, and comes out on Update my bag", () => {
    expect(lineView(two, basket, RESERVED)).toMatchObject({
      stepper: null,
      // The notice leads with the stock line's words, so the line says them once.
      stock: null,
      notice: {
        kind: "warning",
        lead: "Temporarily reserved.",
        rest: "Someone is paying for the last one right now. If their payment doesn't go through, it's back within 10 minutes. Update my bag takes it out.",
      },
      fix: 0,
      returns: null,
    })
  })

  it("says how many are left when the bag holds more, and lowers the line to that, by minus or Update my bag", () => {
    expect(lineView(holding(3), basket, counted(2))).toMatchObject({
      stock: null,
      stepper: { down: 2, up: null, note: null },
      notice: { kind: "info", lead: "Only 2 left now.", rest: null },
      fix: 2,
    })
    // Medusa refuses any quantity above the stock: three in the bag, one left.
    expect(lineView(holding(3), basket, counted(1))).toMatchObject({
      stepper: { down: 1, up: null, note: null },
      notice: { kind: "info", lead: "Only 1 left now.", rest: null },
      fix: 1,
    })
  })

  it("keeps a line the stall no longer shows, under the cart's own words, with only Remove", () => {
    const gone = {
      href: null,
      about: null,
      photo: null,
      each: null,
      stock: null,
      stepper: null,
      notice: { kind: "info", lead: "No longer available.", rest: null },
      // Update my bag takes it out.
      fix: 0,
    }
    expect(lineView(two, null, counted(3))).toMatchObject({
      ...gone,
      title: "Sabai basket",
      price: "₹2,500",
    })
    // The piece is there, but the line's variant is no longer one of its own.
    expect(
      lineView(two, { ...basket, variants: [{ id: "variant_c", options: STANDARD }] }, counted(3))
    ).toMatchObject(gone)
  })

  it("keeps a line whose piece couldn't be read under the cart's own words, and still steps it", () => {
    expect(lineView(two, UNREAD, counted(3))).toEqual({
      id: "cali_01",
      variant: "variant_b",
      title: "Sabai basket",
      option: null,
      about: null,
      href: "/products/sabai-basket",
      photo: null,
      price: "₹2,500",
      each: "₹1,250 each",
      quantity: 2,
      stock: { mark: "last-few", lead: "3 left in this batch", rest: null },
      // Its facts couldn't be read: no tag, no returns line, and none for the bag's cash.
      tags: [],
      returns: null,
      facts: null,
      stepper: { down: 1, up: 3, note: "1 more available" },
      // A read that failed is no sign the piece has gone.
      notice: null,
      fix: null,
    })
  })

  // The store's own case: the old bag line names the chosen option and links to it.
  it("names the chosen option of a piece of more than one variant, and opens its page on it", () => {
    const options = (value: string) => [{ title: "Lid", value }]
    const lidded: PieceDetail = {
      ...basket,
      variants: [
        { id: "variant_a", options: options("Without") },
        { id: "variant_b", options: options("With") },
      ],
    }
    expect(lineView(two, lidded, counted(3))).toMatchObject({
      option: "Lid: With",
      href: "/products/sabai-basket?variant=variant_b",
    })
  })

  it("states no count for a piece the stall doesn't count, or whose stock couldn't be read", () => {
    expect(lineView(two, basket, counted(null))).toMatchObject({
      stock: null,
      stepper: { down: 1, up: 3, note: null },
      notice: null,
      fix: null,
    })
  })
})

// The old bagView cases of the changed bag's notice, read from the lines this store draws (ADR
// 0087), a piece another shopper is paying for among them (ADR 0137).
// The store's own cases for a made-to-order line, the old bag page's case in the words of this
// store's fields (ADR 0114).
describe("lineView of a made-to-order piece", () => {
  const bedspread: PieceDetail = {
    handle: "kantha-bedspread",
    title: "Kantha bedspread",
    craftLine: "Kantha, Birbhum",
    about: "Kantha, Birbhum. One bedspread.",
    photo: null,
    description: null,
    variants: [{ id: "variant_bed", options: STANDARD }],
    facts: {
      stock_nature: "made_to_order",
      dispatch_days_min: 21,
      dispatch_days_max: 28,
      cod_eligible: false,
      returnable: false,
    },
  }
  const [line] = toBag({
    id: "cart_01",
    item_total: 14500,
    items: [
      {
        id: "cali_01",
        variant_id: "variant_bed",
        product_handle: "kantha-bedspread",
        product_title: "Kantha bedspread",
        title: "Default variant",
        quantity: 1,
        unit_price: 14500,
        total: 14500,
      },
    ],
  }).lines

  it("keeps the quantity it went in at, with its days in a tag and why it can't be returned", () => {
    expect(lineView(line!, bedspread, counted(null))).toMatchObject({
      stock: null,
      stepper: null,
      tags: ["Made to order, 21 to 28 days"],
      returns: "You can't return this piece (made to order).",
      facts: bedspread.facts,
      notice: null,
      fix: null,
    })
  })

  it("names the pieces that take cash off the bag, made to order or not, by the shared rule", () => {
    const made = lineView(line!, bedspread, counted(null))
    const total = toPaise(1450)
    expect(cashRefusal([made], total)).toBe(
      "Kantha bedspread is made to order and can't be paid for on delivery, so this order needs paying online."
    )
    // Cash taken off by the operator, not by being made to order.
    const plain = {
      ...made,
      title: "Brass lamp",
      facts: { ...bedspread.facts, stock_nature: "small_batch" as const },
    }
    expect(cashRefusal([made, plain], total)).toBe(
      "Kantha bedspread and Brass lamp can't be paid for on delivery, so this order needs paying online."
    )
    expect(
      cashRefusal([{ ...made, facts: { ...bedspread.facts, cod_eligible: true } }], total)
    ).toBeNull()
    // A line whose piece couldn't be read takes no part.
    expect(cashRefusal([{ ...made, facts: null }], total)).toBeNull()
  })

  // The old bagView case of the limit's reason, in a line of the card's own under its title, which
  // already says cash isn't offered (ADR 0137).
  it("says a bag past the cash limit is past it, and nothing at the limit", () => {
    const fine = lineView(
      line!,
      { ...bedspread, facts: { ...bedspread.facts, cod_eligible: true } },
      null
    )
    expect(cashRefusal([fine], toPaise(9000))).toBe("It's for orders up to ₹5,000.")
    expect(cashRefusal([fine], toPaise(5000))).toBeNull()
  })
})

// The old bagView cases of the ticks under the summary and the note under Checkout (ADR 0137).
// Free delivery's sum is the one Medusa's way to deliver sets (ADR 0084).
describe("bagPromises", () => {
  const standard: Delivery = {
    id: "so_1",
    name: "Standard delivery",
    fee: toPaise(99),
    freeFrom: toPaise(1500),
  }

  it("makes the stall's three promises while the bag keeps them, and none of cash on delivery while the card refuses it", () => {
    expect(bagPromises(standard, true)).toEqual([
      "Free delivery from ₹1,500",
      "Cash on delivery on bags up to ₹5,000",
      "Free pickup if you return within 7 days",
    ])
    // No tick promises what the card above it refuses.
    expect(bagPromises(standard, false)).toEqual([
      "Free delivery from ₹1,500",
      "Free pickup if you return within 7 days",
    ])
  })

  it("promises no free delivery while Medusa's way to deliver is never free, or there is none", () => {
    expect(bagPromises({ ...standard, freeFrom: null }, true)).not.toContain(
      "Free delivery from ₹1,500"
    )
    expect(bagPromises(null, true)[0]).toBe("Cash on delivery on bags up to ₹5,000")
  })
})

describe("HOLD_NOTE", () => {
  it("says a bag holds nothing, and that the pieces are held while the shopper pays, for the shared hold length", () => {
    expect(HOLD_NOTE).toBe(
      "Adding a piece to your bag doesn't hold it. We hold your pieces for 10 minutes while you pay."
    )
  })
})

describe("bagChange", () => {
  const stole: PieceDetail = {
    handle: "kantha-stole",
    title: "Kantha stole in indigo",
    craftLine: "Kantha, Birbhum",
    about: "Kantha, Birbhum. One stole.",
    photo: null,
    description: null,
    variants: [{ id: "variant_1", options: STANDARD }],
    facts: {
      stock_nature: "small_batch",
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      cod_eligible: true,
      returnable: true,
    },
  }
  const basket: PieceDetail = {
    ...stole,
    handle: "sabai-basket",
    variants: [{ id: "variant_b", options: STANDARD }],
  }
  const bag = (baskets: number) =>
    toBag({
      id: "cart_01",
      item_total: 1250 * baskets + 5190,
      items: [
        {
          id: "line_1",
          variant_id: "variant_b",
          product_handle: "sabai-basket",
          product_title: "Sabai basket with lid",
          title: "Default variant",
          quantity: baskets,
          unit_price: 1250,
          total: 1250 * baskets,
        },
        {
          id: "line_2",
          variant_id: "variant_1",
          product_handle: "kantha-stole",
          product_title: "Kantha stole in indigo",
          title: "Default variant",
          quantity: 1,
          unit_price: 5190,
          total: 5190,
        },
      ],
    })
  /** The bag's lines, each piece read, with what the stall has left of the basket and the stole. */
  const changeOf = (baskets: number, left: readonly [number, number]) => {
    const [basketLine, stoleLine] = bag(baskets).lines
    if (!basketLine || !stoleLine) throw new Error("The fixture's bag holds two lines.")
    return bagChange([
      lineView(basketLine, basket, counted(left[0])),
      lineView(stoleLine, stole, counted(left[1])),
    ])
  }

  it("states once that pieces have changed, with every line's fix for Update my bag, and nothing while every line can be bought", () => {
    expect(changeOf(1, [3, 1])).toBeNull()
    // Fewer left than the line holds lowers it to what is left; a sold piece comes out.
    expect(changeOf(3, [1, 0])).toEqual({
      lead: "Two pieces have changed.",
      rest: "Update your bag to carry on to checkout.",
      fixes: [
        { line: "line_1", quantity: 1 },
        { line: "line_2", quantity: 0 },
      ],
    })
    expect(changeOf(1, [3, 0])).toEqual({
      lead: "One piece has changed.",
      rest: "Update your bag to carry on to checkout.",
      fixes: [{ line: "line_2", quantity: 0 }],
    })
    // A piece another shopper is paying for can't be bought now, so it comes out too.
    const [basketLine, stoleLine] = bag(1).lines
    expect(
      bagChange([lineView(basketLine!, basket, counted(3)), lineView(stoleLine!, stole, RESERVED)])
    ).toEqual({
      lead: "One piece has changed.",
      rest: "Update your bag to carry on to checkout.",
      fixes: [{ line: "line_2", quantity: 0 }],
    })
  })

  it("comes out of a line whose piece the stall no longer shows", () => {
    const [basketLine, stoleLine] = bag(2).lines
    if (!basketLine || !stoleLine) throw new Error("The fixture's bag holds two lines.")
    const change = bagChange([
      lineView(basketLine, basket, counted(3)),
      lineView(stoleLine, null, counted(1)),
    ])
    expect(change?.fixes).toEqual([{ line: "line_2", quantity: 0 }])
  })
})
