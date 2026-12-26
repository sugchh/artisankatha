import { FetchError } from "@medusajs/js-sdk"
import { refresh } from "next/cache"
import { redirect } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { StoreCart, toBag } from "@/lib/bag"
import { CART_FIELDS, readBag } from "@/lib/data/bag"
import { deliveryOf } from "@/lib/data/delivery"
import { readPiece } from "@/lib/data/pieces"
import { readSession, sessionHeaders } from "@/lib/data/session"
import { readPauseNotice } from "@/lib/data/storefront"
import { clearSessionToken, writeCartId } from "@/lib/medusa/cookies"
import type { PieceDetail } from "@/lib/piece"
import { customerMessage, toPaise } from "@artisankatha/shared"

import { addToBag, changeBagLine, updateBag } from "./bag"

/** A one-variant piece's one option value, as Medusa names it. */
const STANDARD = [{ title: "Variant", value: "Standard" }]

// The old actions/bag.test.ts, whole since lesson 83 brought Update my bag's cases (ADR 0087). Each
// add answers the bag drawer's words, as there (ADR 0079), its two notes from how Medusa delivers
// the bag (ADR 0084), its cash note from every piece's facts (ADR 0114), and its Checkout from the
// session (ADR 0092). The one that steps the
// quantity by a post is left out (ADR 0078). The old store's two cash cases read the bag's other
// pieces from its catalogue; here each is the product route's piece, so the cases put a
// made-to-order basket in the bag first. Each press on a bag line answers what it
// did, at the line (ADR 0085). One Update my bag case waits for the code of a held piece (slice
// 58). The reads, the SDK, the request's headers, the session and the cookie are stubbed: each case
// says what is written to Medusa and what the form is told.

const cart = {
  create: vi.fn(),
  createLineItem: vi.fn(),
  updateLineItem: vi.fn(),
  deleteLineItem: vi.fn(),
}

// The server-only guard is empty here, as in the data reads' own tests.
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ refresh: vi.fn() }))
// The router names the action it fetches in a header; a plain form post has none.
const requestHeaders = new Headers()
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT;${path}`)
  }),
}))
vi.mock("@/lib/data/pieces", () => ({
  readPiece: vi.fn(),
  regionId: vi.fn(async () => "reg_india"),
}))
vi.mock("@/lib/data/bag", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data/bag")>()),
  readBag: vi.fn(),
}))
vi.mock("@/lib/data/delivery", () => ({ deliveryOf: vi.fn() }))
vi.mock("@/lib/data/storefront", () => ({ readPauseNotice: vi.fn(async () => null) }))
vi.mock("@/lib/data/session", () => ({
  readSession: vi.fn(async () => null),
  sessionHeaders: vi.fn(async () => undefined),
}))
vi.mock("@/lib/medusa/cookies", () => ({ writeCartId: vi.fn(), clearSessionToken: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ store: { cart } }) }))

const piece = vi.mocked(readPiece)
const bag = vi.mocked(readBag)
const delivery = vi.mocked(deliveryOf)

const DIARY: PieceDetail = {
  handle: "sky-blue-floral-diary",
  title: "Sky Blue Floral Diary",
  craftLine: "Kantha, Birbhum",
  about: "Kantha, Birbhum. One diary.",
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

/** A made-to-order basket that takes no cash, already in the bag in two cases. */
const BASKET: PieceDetail = {
  ...DIARY,
  handle: "sabai-basket",
  title: "Sabai basket",
  variants: [{ id: "variant_b", options: STANDARD }],
  facts: { ...DIARY.facts, stock_nature: "made_to_order", cod_eligible: false, returnable: false },
}

/** An open bag holding the basket, as the cookie's cart reads. */
const withBasket = () =>
  toBag(
    StoreCart.parse({
      id: "cart_open",
      item_total: 1250,
      items: [
        {
          id: "line_b",
          title: "Default",
          variant_id: "variant_b",
          product_handle: BASKET.handle,
          product_title: BASKET.title,
          quantity: 1,
          unit_price: 1250,
          total: 1250,
        },
      ],
    })
  )

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}
const diary = form({ handle: DIARY.handle, variant: "variant_1" })

/** The cart routes' answer, with the diary in it as many times as asked, and none at nought. */
const answer = (id: string, quantity = 1) => ({
  cart: {
    id,
    item_total: 450 * quantity,
    items:
      quantity > 0
        ? [
            {
              id: "line_1",
              title: "Default",
              variant_id: "variant_1",
              product_handle: DIARY.handle as string | null,
              product_title: DIARY.title,
              quantity,
              unit_price: 450,
              total: 450 * quantity,
            },
          ]
        : [],
  },
})

const FAILED = {
  ok: false,
  code: "add_failed",
  message: "We couldn't add this piece to your bag just now. Try again in a moment.",
}
const UNAVAILABLE = {
  ok: false,
  code: "unavailable",
  message: "This piece is no longer available.",
}

beforeEach(() => {
  vi.clearAllMocks()
  requestHeaders.set("next-action", "60f035e9")
  piece.mockResolvedValue(DIARY)
  bag.mockResolvedValue(null)
  cart.create.mockResolvedValue(answer("cart_new"))
  cart.createLineItem.mockResolvedValue(answer("cart_open", 2))
  // Medusa's one way to deliver, as set-up-delivery makes it: ₹99, and nothing from ₹1,500.
  delivery.mockResolvedValue({
    id: "so_1",
    name: "Standard delivery",
    fee: toPaise(99),
    freeFrom: toPaise(1500),
  })
})

describe("addToBag", () => {
  it("starts a bag in the India region with a first piece, in one request, sets the cookie and answers the drawer's words", async () => {
    expect(await addToBag(null, diary)).toEqual({
      ok: true,
      drawer: {
        line: {
          title: "Sky Blue Floral Diary",
          option: null,
          craftLine: "Kantha, Birbhum",
          quantity: "Quantity 1",
          price: "₹450",
          photo: null,
        },
        subtotalLabel: "Bag subtotal, 1 piece",
        subtotal: "₹450",
        notes: {
          free: { text: "Add ₹1,050 more for free delivery.", met: false },
          cash: "Cash on delivery is available for this bag.",
          line: "Add ₹1,050 more for free delivery. Cash on delivery is available for this bag.",
        },
        pauseNotice: null,
        announcement: "Added. Subtotal ₹450.",
      },
      // Not signed in: the session's stub answers none.
      checkoutHref: "/login?next=%2Fcheckout",
    })

    expect(piece).toHaveBeenCalledWith(DIARY.handle)
    // The cart is made with its piece, so a refused first piece leaves no cart behind.
    expect(cart.create).toHaveBeenCalledWith(
      { region_id: "reg_india", items: [{ variant_id: "variant_1", quantity: 1 }] },
      { fields: expect.stringContaining("items.quantity") },
      undefined
    )
    expect(cart.createLineItem).not.toHaveBeenCalled()
    expect(writeCartId).toHaveBeenCalledWith("cart_new")
    expect(refresh).toHaveBeenCalled()
  })

  it("points the drawer's Checkout at Sign in for a shopper who is not signed in, and at the checkout otherwise", async () => {
    expect(await addToBag(null, diary)).toMatchObject({
      ok: true,
      checkoutHref: "/login?next=%2Fcheckout",
    })
    vi.mocked(readSession).mockResolvedValueOnce({ token: "jwt", customerId: "cus_1" })
    expect(await addToBag(null, diary)).toMatchObject({ ok: true, checkoutHref: "/checkout" })
  })

  it("still adds while ordering is paused, and the drawer's words carry the pause notice", async () => {
    vi.mocked(readPauseNotice).mockResolvedValueOnce("Checkout is paused for now.")
    const state = await addToBag(null, diary)

    expect(cart.create).toHaveBeenCalled()
    expect(writeCartId).toHaveBeenCalledWith("cart_new")
    expect(state).toMatchObject({
      ok: true,
      drawer: { pauseNotice: "Checkout is paused for now." },
    })
  })

  it("reads the bag's other pieces before the write, so the drawer answers cash on delivery for the whole bag", async () => {
    // A made-to-order basket in the bag takes no cash, read for every other piece before the write.
    bag.mockResolvedValue(withBasket())
    piece.mockImplementation(async (handle) => (handle === BASKET.handle ? BASKET : DIARY))

    expect(await addToBag(null, diary)).toMatchObject({
      ok: true,
      drawer: { notes: { cash: "Cash on delivery isn't offered for this bag." } },
    })
    expect(piece).toHaveBeenCalledWith(BASKET.handle)
    expect(piece.mock.invocationCallOrder.at(-1)).toBeLessThan(
      cart.createLineItem.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("writes nothing when the bag's pieces cannot be read, and says the add failed", async () => {
    bag.mockResolvedValue(withBasket())
    piece.mockImplementation(async (handle) => {
      if (handle === BASKET.handle) throw new Error("product route down")
      return DIARY
    })

    expect(await addToBag(null, diary)).toMatchObject({ ok: false, code: "add_failed" })
    expect(cart.createLineItem).not.toHaveBeenCalled()
    expect(writeCartId).not.toHaveBeenCalled()
  })

  it("starts and fills a signed-in shopper's bag with their token, so the bag is theirs from its first piece", async () => {
    const token = { authorization: "Bearer jwt" }
    vi.mocked(sessionHeaders).mockResolvedValueOnce(token)
    await addToBag(null, diary)
    bag.mockResolvedValue({ id: "cart_open", lines: [], count: 0, subtotal: toPaise(0) })
    vi.mocked(sessionHeaders).mockResolvedValueOnce(token)
    await addToBag(null, diary)

    expect(cart.create).toHaveBeenCalledWith(expect.anything(), expect.anything(), token)
    expect(cart.createLineItem).toHaveBeenCalledWith(
      "cart_open",
      expect.anything(),
      expect.anything(),
      token
    )
  })

  it("asks Medusa how it delivers the bag just written to, by the id in its answer, for the drawer's notes", async () => {
    await addToBag(null, diary)
    expect(delivery).toHaveBeenCalledWith("cart_new")

    bag.mockResolvedValue({ id: "cart_open", lines: [], count: 0, subtotal: toPaise(0) })
    await addToBag(null, diary)
    expect(delivery).toHaveBeenLastCalledWith("cart_open")
  })

  it("still answers the add when that read fails, with no notes in the drawer, and logs the read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    delivery.mockRejectedValue(new TypeError("fetch failed"))

    expect(await addToBag(null, diary)).toMatchObject({
      ok: true,
      drawer: { subtotal: "₹450", notes: null },
    })
    expect(writeCartId).toHaveBeenCalledWith("cart_new")
    expect(logged).toHaveBeenCalledWith("drawer_delivery_unavailable", expect.any(Object))
    logged.mockRestore()
  })

  it("adds to the open bag the cookie names, without starting another", async () => {
    bag.mockResolvedValue({ id: "cart_open", lines: [], count: 0, subtotal: toPaise(0) })

    // The drawer says what the bag holds after the write: the open bag held one already.
    expect(await addToBag(null, diary)).toMatchObject({
      ok: true,
      drawer: { line: { quantity: "Quantity 2", price: "₹900" }, subtotal: "₹900" },
    })
    expect(cart.createLineItem).toHaveBeenCalledWith(
      "cart_open",
      { variant_id: "variant_1", quantity: 1 },
      { fields: expect.stringContaining("items.quantity") },
      undefined
    )
    expect(cart.create).not.toHaveBeenCalled()
    expect(writeCartId).toHaveBeenCalledWith("cart_open")
  })

  // The store's own (ADR 0194): Medusa gives today's price to the piece that goes in, and to it alone.
  it("shows the drawer's subtotal with the bag's other pieces at today's price, or as Medusa answered while nobody can say", async () => {
    const both = (basket: number) => {
      const { cart: added } = answer("cart_open")
      const items = [
        ...added.items,
        ...withBasket().lines.map(({ id, variantId, handle, title }) => ({
          ...{ id, variant_id: variantId, product_handle: handle, product_title: title },
          ...{ title: "Default", quantity: 1, unit_price: basket, total: basket },
        })),
      ]
      return { cart: { ...added, item_total: 450 + basket, items } }
    }
    piece.mockImplementation(async (handle) => (handle === BASKET.handle ? BASKET : DIARY))
    cart.createLineItem.mockResolvedValue(both(1250))

    bag.mockResolvedValueOnce(withBasket())
    bag.mockResolvedValueOnce(toBag(StoreCart.parse(both(1500).cart)))
    expect(await addToBag(null, diary)).toMatchObject({ drawer: { subtotal: "₹1,950" } })
    expect(bag).toHaveBeenLastCalledWith("today")

    bag.mockResolvedValueOnce(withBasket())
    bag.mockRejectedValueOnce(new TypeError("fetch failed"))
    expect(await addToBag(null, diary)).toMatchObject({ drawer: { subtotal: "₹1,700" } })

    // A bag of this piece alone has every price from the add itself.
    bag.mockReset().mockResolvedValue(null)
    cart.create.mockResolvedValue(answer("cart_new"))
    await addToBag(null, diary)
    expect(bag).toHaveBeenCalledTimes(1)
  })

  it("puts the chosen quantity in the bag, on a first piece and on a later one", async () => {
    const three = form({ handle: DIARY.handle, variant: "variant_1", quantity: "3" })
    cart.create.mockResolvedValue(answer("cart_new", 3))

    expect(await addToBag(null, three)).toMatchObject({
      ok: true,
      drawer: { line: { quantity: "Quantity 3" }, subtotalLabel: "Bag subtotal, 3 pieces" },
    })
    expect(cart.create).toHaveBeenCalledWith(
      { region_id: "reg_india", items: [{ variant_id: "variant_1", quantity: 3 }] },
      { fields: expect.stringContaining("items.quantity") },
      undefined
    )

    bag.mockResolvedValue({ id: "cart_open", lines: [], count: 0, subtotal: toPaise(0) })
    await addToBag(null, three)
    expect(cart.createLineItem).toHaveBeenCalledWith(
      "cart_open",
      { variant_id: "variant_1", quantity: 3 },
      { fields: expect.stringContaining("items.quantity") },
      undefined
    )
  })

  it("adds one piece when the form carries no quantity, or one that is no count", async () => {
    for (const quantity of ["", "0", "-2", "1.5", "many", "11"]) {
      cart.create.mockClear()
      await addToBag(null, form({ handle: DIARY.handle, variant: "variant_1", quantity }))
      expect(cart.create).toHaveBeenCalledWith(
        { region_id: "reg_india", items: [{ variant_id: "variant_1", quantity: 1 }] },
        { fields: expect.stringContaining("items.quantity") },
        undefined
      )
    }
  })

  it("writes nothing for a piece the stall does not show, or a variant the piece does not have", async () => {
    piece.mockResolvedValueOnce(null)
    expect(await addToBag(null, diary)).toEqual(UNAVAILABLE)
    expect(await addToBag(null, form({ handle: DIARY.handle, variant: "variant_x" }))).toEqual(
      UNAVAILABLE
    )
    expect(await addToBag(null, form({}))).toEqual(UNAVAILABLE)
    expect(bag).not.toHaveBeenCalled()
    expect(cart.create).not.toHaveBeenCalled()
    expect(cart.createLineItem).not.toHaveBeenCalled()
    expect(writeCartId).not.toHaveBeenCalled()
  })

  it("writes nothing when the quantity would take a line past the ten it holds, and says so", async () => {
    const holding = (quantity: number) => ({
      id: "cart_open",
      lines: [
        {
          id: "line_1",
          variantId: "variant_1",
          handle: DIARY.handle,
          title: DIARY.title,
          quantity,
          unitPrice: toPaise(450),
          total: toPaise(450 * quantity),
        },
      ],
      count: quantity,
      subtotal: toPaise(450 * quantity),
    })
    const MOST = { ok: false, code: "most_in_bag", message: "A bag takes 10 of a piece at most." }

    bag.mockResolvedValue(holding(10))
    expect(await addToBag(null, diary)).toEqual(MOST)
    // Eight in the bag and three more asked for: a page drawn before the bag took some.
    bag.mockResolvedValue(holding(8))
    const three = form({ handle: DIARY.handle, variant: "variant_1", quantity: "3" })
    expect(await addToBag(null, three)).toEqual(MOST)
    expect(cart.createLineItem).not.toHaveBeenCalled()
  })

  // The store's own case: a made-to-order piece's days are for one (ADR 0114).
  it("writes nothing for a second made-to-order piece, or for one asked for twice, and says why", async () => {
    const MADE = { ...DIARY, facts: { ...DIARY.facts, stock_nature: "made_to_order" as const } }
    const ONE = {
      ok: false,
      code: "one_at_a_time",
      message: "This piece is made to order, so your bag takes one of it.",
    }
    piece.mockResolvedValue(MADE)
    bag.mockResolvedValue(toBag(StoreCart.parse(answer("cart_open", 1).cart)))
    expect(await addToBag(null, diary)).toEqual(ONE)
    bag.mockResolvedValue(null)
    const two = form({ handle: DIARY.handle, variant: "variant_1", quantity: "2" })
    expect(await addToBag(null, two)).toEqual(ONE)
    expect(cart.create).not.toHaveBeenCalled()
    expect(cart.createLineItem).not.toHaveBeenCalled()
  })

  it("answers the stall's stock refusal in the shared words, logs no failure and draws the page again", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    const refusal = new FetchError(customerMessage("insufficient_inventory"), "Bad Request", 400)
    const refused = {
      ok: false,
      code: "insufficient_inventory",
      message: "We don't have that many of this piece. Try a smaller number.",
    }

    // One more than the stall has, added to the open bag.
    bag.mockResolvedValue({ id: "cart_open", lines: [], count: 0, subtotal: toPaise(0) })
    cart.createLineItem.mockRejectedValue(refusal)
    expect(await addToBag(null, diary)).toEqual(refused)
    expect(refresh).toHaveBeenCalledTimes(1)

    // A first piece that sold while the page was open: the one request is refused whole.
    bag.mockResolvedValue(null)
    cart.create.mockRejectedValue(refusal)
    expect(await addToBag(null, diary)).toEqual(refused)
    expect(cart.createLineItem).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(writeCartId).not.toHaveBeenCalled()
    // A refusal is the stall answering, not a failure to report.
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })

  it("writes nothing when the piece cannot be read, and says the add failed in the buy row's own words", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    piece.mockRejectedValueOnce(new TypeError("fetch failed"))

    expect(await addToBag(null, diary)).toEqual(FAILED)
    expect(logged).toHaveBeenCalledWith("bag_add_failed", expect.any(Object))
    expect(cart.create).not.toHaveBeenCalled()
    expect(writeCartId).not.toHaveBeenCalled()
    logged.mockRestore()
  })

  it("answers any other failure in plain words, names no service and sets no cookie", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})

    cart.create.mockRejectedValueOnce(new FetchError("No regions found", "Not Found", 404))
    expect(await addToBag(null, diary)).toEqual(FAILED)

    cart.create.mockRejectedValueOnce(new TypeError("fetch failed"))
    expect(await addToBag(null, diary)).toEqual(FAILED)

    // An answer the cart routes don't promise is a failure too.
    cart.create.mockResolvedValueOnce({ cart: { id: "cart_new" } })
    expect(await addToBag(null, diary)).toEqual(FAILED)

    // So is an answer without the line just added.
    cart.create.mockResolvedValueOnce({ cart: { id: "cart_new", item_total: 0, items: [] } })
    expect(await addToBag(null, diary)).toEqual(FAILED)

    expect(refresh).not.toHaveBeenCalled()
    expect(writeCartId).not.toHaveBeenCalled()
    expect(logged).toHaveBeenCalledTimes(4)
    // The SDK's FetchError keeps the name Error, as report.test.ts says.
    expect(logged).toHaveBeenCalledWith("bag_add_failed", { name: "Error", status: 404 })
    logged.mockRestore()
  })
})

describe("changeBagLine", () => {
  const open = (quantity = 2) => toBag(StoreCart.parse(answer("cart_open", quantity).cart))
  const change = (quantity: string, line = "line_1") =>
    changeBagLine(null, form({ line, quantity }))

  beforeEach(() => {
    bag.mockResolvedValue(open())
    cart.updateLineItem.mockResolvedValue(answer("cart_open", 3))
    cart.deleteLineItem.mockResolvedValue({
      id: "line_1",
      object: "line-item",
      deleted: true,
      parent: answer("cart_open", 0).cart,
    })
  })

  it("sets a line's quantity in the bag the cookie names, refreshes the page and answers the announcement", async () => {
    expect(await change("3")).toEqual({
      ok: true,
      removed: null,
      announcement: "Quantity 3. Subtotal ₹1,350.",
    })
    expect(cart.updateLineItem).toHaveBeenCalledWith(
      "cart_open",
      "line_1",
      { quantity: 3 },
      { fields: CART_FIELDS },
      undefined
    )
    expect(cart.deleteLineItem).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("changes a signed-in shopper's line with their token", async () => {
    const token = { authorization: "Bearer jwt" }
    vi.mocked(sessionHeaders).mockResolvedValueOnce(token)

    await change("3")

    expect(cart.updateLineItem).toHaveBeenCalledWith(
      "cart_open",
      "line_1",
      { quantity: 3 },
      expect.anything(),
      token
    )
  })

  it("removes a line at quantity nought, and answers the toast's words with what Undo adds back", async () => {
    expect(await change("0")).toEqual({
      ok: true,
      removed: {
        message: "Removed Sky Blue Floral Diary.",
        // The add action's own fields: the piece, its variant and the line's quantity.
        undo: { handle: "sky-blue-floral-diary", variant: "variant_1", quantity: 2 },
        // What the toast says if Medusa refuses the piece back for stock: whether it
        // sold, is being paid for or has fewer left, there isn't enough of it.
        refused: "We don't have enough of Sky Blue Floral Diary left to put it back.",
      },
    })
    expect(cart.deleteLineItem).toHaveBeenCalledWith(
      "cart_open",
      "line_1",
      { fields: CART_FIELDS },
      undefined
    )
    expect(cart.updateLineItem).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("offers no Undo for a line whose piece Medusa no longer names", async () => {
    const nameless = answer("cart_open", 1)
    nameless.cart.items[0]!.product_handle = null
    bag.mockResolvedValue(toBag(StoreCart.parse(nameless.cart)))
    expect(await change("0")).toMatchObject({ ok: true, removed: { undo: null } })
  })

  it("answers the backend's stock refusal in the shared copy, at the line, and refreshes the page", async () => {
    cart.updateLineItem.mockRejectedValue(
      new FetchError(customerMessage("insufficient_inventory"), "Bad Request", 400)
    )
    expect(await change("4")).toEqual({
      ok: false,
      line: "line_1",
      code: "insufficient_inventory",
      message: "We don't have that many of this piece. Try a smaller number.",
    })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("writes nothing for a line the bag does not hold, a shopper without a bag, or a quantity that is no count", async () => {
    const changed = {
      ok: false,
      line: "line_9",
      code: "bag_changed",
      message: "Your bag has changed. Check it and try again.",
    }
    expect(await change("2", "line_9")).toEqual(changed)
    bag.mockResolvedValue(null)
    expect(await change("2", "line_9")).toEqual(changed)
    // Each refreshes the page, which then shows the bag as it is.
    expect(refresh).toHaveBeenCalledTimes(2)

    bag.mockResolvedValue(open())
    for (const quantity of ["", "-1", "1.5", "two"]) {
      expect(await change(quantity)).toMatchObject({ ok: false, code: "change_failed" })
    }
    expect(cart.updateLineItem).not.toHaveBeenCalled()
    expect(cart.deleteLineItem).not.toHaveBeenCalled()
  })

  it("writes nothing when a press asks for the quantity the line has, as a stopped button posts before the page's scripts arrive", async () => {
    expect(await change("2")).toEqual({
      ok: true,
      removed: null,
      announcement: "Quantity 2. Subtotal ₹900.",
    })
    expect(cart.updateLineItem).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it("answers any other failure in plain words at the line, and names no service", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    const failed = {
      ok: false,
      line: "line_1",
      code: "change_failed",
      message: "We couldn't change your bag just now. Try again in a moment.",
    }

    cart.updateLineItem.mockRejectedValueOnce(new TypeError("fetch failed"))
    expect(await change("3")).toEqual(failed)

    // An answer the contract did not promise is a failure too.
    cart.deleteLineItem.mockResolvedValueOnce({ id: "line_1", deleted: true })
    expect(await change("0")).toEqual(failed)

    // The write may have gone through before its answer could be read, so
    // the page is refreshed each time and shows the bag as it is.
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(logged).toHaveBeenCalledWith("bag_change_failed", expect.any(Object))
    logged.mockRestore()
  })

  it("writes nothing when the bag cannot be read, keeps the page and says the change failed at the pressed line", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    bag.mockRejectedValue(new TypeError("fetch failed"))

    for (const quantity of ["3", "0"]) {
      expect(await change(quantity)).toEqual({
        ok: false,
        line: "line_1",
        code: "change_failed",
        message: "We couldn't change your bag just now. Try again in a moment.",
      })
    }
    expect(logged).toHaveBeenCalledWith("bag_change_failed", expect.any(Object))
    expect(cart.updateLineItem).not.toHaveBeenCalled()
    expect(cart.deleteLineItem).not.toHaveBeenCalled()
    // Nothing was written, so the page is kept: a refresh would read the bag again and land on the error page.
    expect(refresh).not.toHaveBeenCalled()

    // A press before the page hydrated: the bag page loaded afresh, as for a failed write.
    requestHeaders.delete("next-action")
    await expect(change("3")).rejects.toThrow("NEXT_REDIRECT;/bag")
    expect(redirect).toHaveBeenCalledTimes(1)
    logged.mockRestore()
  })

  it("answers a plain form post, made before the page hydrated, with a redirect back to the bag, whatever the outcome", async () => {
    requestHeaders.delete("next-action")

    // A change that went through: the write is made, then the page is loaded afresh.
    await expect(change("3")).rejects.toThrow("NEXT_REDIRECT;/bag")
    expect(cart.updateLineItem).toHaveBeenCalledTimes(1)
    await expect(change("0")).rejects.toThrow("NEXT_REDIRECT;/bag")
    expect(cart.deleteLineItem).toHaveBeenCalledTimes(1)

    // A refusal, a line that has gone and a failure: the bag page says what is true now.
    cart.updateLineItem.mockRejectedValueOnce(
      new FetchError(customerMessage("insufficient_inventory"), "Bad Request", 400)
    )
    await expect(change("4")).rejects.toThrow("NEXT_REDIRECT;/bag")
    await expect(change("2", "line_9")).rejects.toThrow("NEXT_REDIRECT;/bag")
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    cart.updateLineItem.mockRejectedValueOnce(new TypeError("fetch failed"))
    await expect(change("3")).rejects.toThrow("NEXT_REDIRECT;/bag")
    logged.mockRestore()

    expect(redirect).toHaveBeenCalledTimes(5)
  })
})

describe("updateBag", () => {
  type Held = Readonly<{
    id: string
    variant: string
    handle: string
    title: string
    price: number
  }>
  const STOLE: Held = {
    id: "line_1",
    variant: "variant_1",
    handle: "kantha-stole",
    title: "Kantha stole in indigo",
    price: 5190,
  }
  const BASKET: Held = {
    id: "line_2",
    variant: "variant_b",
    handle: "sabai-basket",
    title: "Sabai basket with lid",
    price: 1250,
  }
  /** The cart routes' answer holding each piece at its quantity. */
  const cartOf = (...lines: (readonly [Held, number])[]) => {
    const sum = lines.reduce((total, [held, quantity]) => total + held.price * quantity, 0)
    return {
      cart: {
        id: "cart_open",
        completed_at: null,
        original_item_total: sum,
        item_total: sum,
        shipping_total: 0,
        total: sum,
        items: lines.map(([held, quantity]) => ({
          id: held.id,
          title: "Standard",
          variant_id: held.variant,
          product_handle: held.handle,
          product_title: held.title,
          quantity,
          unit_price: held.price,
          total: held.price * quantity,
        })),
      },
    }
  }
  /** The form "Update my bag" posts: each changed line and the quantity its fix sets. */
  const fixes = (...pairs: (readonly [string, string])[]) => {
    const data = new FormData()
    for (const [line, quantity] of pairs) {
      data.append("line", line)
      data.append("quantity", quantity)
    }
    return data
  }
  const BAG_CHANGED = {
    ok: false,
    code: "bag_changed",
    message: "Your bag has changed. Check it and try again.",
  }
  const UPDATE_FAILED = {
    ok: false,
    code: "update_failed",
    message: "We couldn't update your bag just now. Try again in a moment.",
  }

  beforeEach(() => {
    // Three stoles and a basket, as the page read them: one stole left, the basket sold.
    bag.mockResolvedValue(toBag(StoreCart.parse(cartOf([STOLE, 3], [BASKET, 1]).cart)))
    cart.updateLineItem.mockResolvedValue(cartOf([STOLE, 1], [BASKET, 1]))
    cart.deleteLineItem.mockResolvedValue({
      id: "line_2",
      object: "line-item",
      deleted: true,
      parent: cartOf([STOLE, 1]).cart,
    })
  })

  it("applies every fix the page showed in one press, in order, then refreshes the page and announces the bag", async () => {
    expect(await updateBag(null, fixes(["line_1", "1"], ["line_2", "0"]))).toEqual({
      ok: true,
      announcement: "Your bag is updated. Subtotal ₹5,190.",
    })
    expect(cart.updateLineItem).toHaveBeenCalledWith(
      "cart_open",
      "line_1",
      { quantity: 1 },
      { fields: CART_FIELDS },
      undefined
    )
    expect(cart.deleteLineItem).toHaveBeenCalledWith(
      "cart_open",
      "line_2",
      { fields: CART_FIELDS },
      undefined
    )
    // One write at a time, in the order the lines stand.
    expect(cart.updateLineItem.mock.invocationCallOrder[0]).toBeLessThan(
      cart.deleteLineItem.mock.invocationCallOrder[0]!
    )
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("says so when the fixes leave the bag empty", async () => {
    bag.mockResolvedValue(toBag(StoreCart.parse(cartOf([BASKET, 1]).cart)))
    cart.deleteLineItem.mockResolvedValue({
      id: "line_2",
      object: "line-item",
      deleted: true,
      parent: cartOf().cart,
    })
    expect(await updateBag(null, fixes(["line_2", "0"]))).toEqual({
      ok: true,
      announcement: "Your bag is updated. It's empty now.",
    })
  })

  it("writes nothing when the bag no longer matches the page: a line it does not hold, a fix that lowers nothing, or no bag", async () => {
    expect(await updateBag(null, fixes(["line_1", "1"], ["line_9", "0"]))).toEqual(BAG_CHANGED)
    // Another tab has already lowered the stoles to three or fewer.
    expect(await updateBag(null, fixes(["line_1", "3"]))).toEqual(BAG_CHANGED)
    bag.mockResolvedValue(null)
    expect(await updateBag(null, fixes(["line_1", "1"]))).toEqual(BAG_CHANGED)
    // Each refreshes the page, which then shows the bag as it is.
    expect(refresh).toHaveBeenCalledTimes(3)
    expect(cart.updateLineItem).not.toHaveBeenCalled()
    expect(cart.deleteLineItem).not.toHaveBeenCalled()
  })

  it("writes nothing for a form that carries no fix, or one that is not a line and a count", async () => {
    for (const data of [
      fixes(),
      fixes(["line_1", "two"]),
      fixes(["line_1", "-1"]),
      fixes(["", "0"]),
    ]) {
      expect(await updateBag(null, data)).toEqual(UPDATE_FAILED)
    }
    const unpaired = fixes(["line_1", "1"])
    unpaired.append("line", "line_2")
    expect(await updateBag(null, unpaired)).toEqual(UPDATE_FAILED)
    // The page names each line once.
    expect(await updateBag(null, fixes(["line_2", "0"], ["line_2", "0"]))).toEqual(UPDATE_FAILED)
    expect(cart.updateLineItem).not.toHaveBeenCalled()
    expect(cart.deleteLineItem).not.toHaveBeenCalled()
  })

  it("answers the backend's stock refusal part way through as a changed bag, and refreshes the page to show it", async () => {
    // Fewer stoles are left now than when the page was read.
    cart.updateLineItem.mockRejectedValue(
      new FetchError(customerMessage("insufficient_inventory"), "Bad Request", 400)
    )
    expect(await updateBag(null, fixes(["line_1", "1"], ["line_2", "0"]))).toEqual(BAG_CHANGED)
    expect(cart.deleteLineItem).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("answers any other refusal the backend codes in the shared copy, unreported, and refreshes the page", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    cart.deleteLineItem.mockRejectedValue(
      new FetchError(customerMessage("temporarily_reserved"), "Bad Request", 400)
    )
    expect(await updateBag(null, fixes(["line_2", "0"]))).toEqual({
      ok: false,
      code: "temporarily_reserved",
      message: customerMessage("temporarily_reserved"),
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })

  it("answers any other failure in plain words, names no service, and refreshes the page, since a write may have gone through", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    cart.deleteLineItem.mockRejectedValueOnce(new TypeError("fetch failed"))
    expect(await updateBag(null, fixes(["line_1", "1"], ["line_2", "0"]))).toEqual(UPDATE_FAILED)
    // An answer the contract did not promise is a failure too.
    cart.deleteLineItem.mockResolvedValueOnce({ id: "line_2", deleted: true })
    expect(await updateBag(null, fixes(["line_2", "0"]))).toEqual(UPDATE_FAILED)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(logged).toHaveBeenCalledWith("bag_update_failed", expect.any(Object))
    logged.mockRestore()
  })

  it("writes nothing when the bag cannot be read, keeps the page and says the update failed", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    bag.mockRejectedValue(new TypeError("fetch failed"))

    expect(await updateBag(null, fixes(["line_1", "1"], ["line_2", "0"]))).toEqual(UPDATE_FAILED)
    expect(logged).toHaveBeenCalledWith("bag_update_failed", expect.any(Object))
    expect(cart.updateLineItem).not.toHaveBeenCalled()
    expect(cart.deleteLineItem).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()

    // A press before the page hydrated: the bag page loaded afresh, as for a failed write.
    requestHeaders.delete("next-action")
    await expect(updateBag(null, fixes(["line_1", "1"]))).rejects.toThrow("NEXT_REDIRECT;/bag")
    expect(redirect).toHaveBeenCalledTimes(1)
    logged.mockRestore()
  })

  it("answers a plain form post, made before the page hydrated, with a redirect back to the bag, whatever the outcome", async () => {
    requestHeaders.delete("next-action")
    await expect(updateBag(null, fixes(["line_1", "1"], ["line_2", "0"]))).rejects.toThrow(
      "NEXT_REDIRECT;/bag"
    )
    expect(cart.deleteLineItem).toHaveBeenCalledTimes(1)
    await expect(updateBag(null, fixes(["line_9", "0"]))).rejects.toThrow("NEXT_REDIRECT;/bag")
    expect(redirect).toHaveBeenCalledTimes(2)
  })
})

// The store's own (ADR 0217): the account was closed, or its password saved on another phone, while this
// browser kept its session. Its bag needs the shopper, so a press goes to Sign in and back.
describe("a press once the session is over", () => {
  const ended = new FetchError("Unauthorized", "Unauthorized", 401)
  const logged = vi.spyOn(console, "error").mockImplementation(() => {})
  const held = toBag(StoreCart.parse(answer("cart_open", 2).cart))
  const lines = (quantity: string) => form({ line: "line_1", quantity })

  it("on Add to bag drops the session and goes to Sign in, and back to the piece", async () => {
    const back = `NEXT_REDIRECT;/login?session=ended&next=%2Fproducts%2F${DIARY.handle}`
    bag.mockRejectedValueOnce(ended)
    await expect(addToBag(null, diary)).rejects.toThrow(back)
    cart.create.mockRejectedValueOnce(ended)
    await expect(addToBag(null, diary)).rejects.toThrow(back)
    expect(clearSessionToken).toHaveBeenCalledTimes(2)
    expect(writeCartId).not.toHaveBeenCalled()
    expect(logged).not.toHaveBeenCalled()
  })

  it("on a line of the bag, or Update my bag, goes the same way and back to the bag", async () => {
    const back = "NEXT_REDIRECT;/login?session=ended&next=%2Fbag"
    for (const press of [changeBagLine, updateBag]) {
      bag.mockRejectedValueOnce(ended)
      await expect(press(null, lines("1"))).rejects.toThrow(back)
      bag.mockResolvedValueOnce(held)
      cart.updateLineItem.mockRejectedValueOnce(ended)
      await expect(press(null, lines("1"))).rejects.toThrow(back)
    }
    expect(clearSessionToken).toHaveBeenCalledTimes(4)
    expect(logged).not.toHaveBeenCalled()
  })
})
