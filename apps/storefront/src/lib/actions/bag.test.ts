import { FetchError } from "@medusajs/js-sdk"
import { refresh } from "next/cache"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readBag } from "@/lib/data/bag"
import { deliveryOf } from "@/lib/data/delivery"
import { readPiece } from "@/lib/data/pieces"
import { writeCartId } from "@/lib/medusa/cookies"
import type { PieceDetail } from "@/lib/piece"
import { customerMessage, toPaise } from "@artisankatha/shared"

import { addToBag, changeBagLine } from "./bag"

// The store's own cases for Add to bag's answers, from the old actions/bag.test.ts. Each add
// answers the bag drawer's words, as there (ADR 0079), its two notes from how Medusa delivers the
// bag (ADR 0084). The old file comes whole with the bag page's presses (lesson 81): most of it is
// that page's changes, and its add cases read a made-to-order piece and a pause, which wait for
// slices 27 and 47. The reads, the SDK and the cookie are stubbed: each case says what is written
// to Medusa and what the buy row is told.

const cart = { create: vi.fn(), createLineItem: vi.fn(), updateLineItem: vi.fn() }

// The server-only guard is empty here, as in the data reads' own tests.
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ refresh: vi.fn() }))
vi.mock("@/lib/data/pieces", () => ({
  readPiece: vi.fn(),
  regionId: vi.fn(async () => "reg_india"),
}))
vi.mock("@/lib/data/bag", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data/bag")>()),
  readBag: vi.fn(),
}))
vi.mock("@/lib/data/delivery", () => ({ deliveryOf: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({ writeCartId: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ store: { cart } }) }))

const piece = vi.mocked(readPiece)
const bag = vi.mocked(readBag)
const delivery = vi.mocked(deliveryOf)

const DIARY: PieceDetail = {
  handle: "sky-blue-floral-diary",
  title: "Sky Blue Floral Diary",
  price: toPaise(450),
  photo: null,
  photos: [],
  categories: [],
  description: null,
  variantId: "variant_1",
}

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}
const diary = form({ handle: DIARY.handle, variant: "variant_1" })

/** The cart routes' answer, with the diary in it as many times as asked. */
const answer = (id: string, quantity = 1) => ({
  cart: {
    id,
    item_total: 450 * quantity,
    items: [
      {
        id: "line_1",
        title: "Default",
        variant_id: "variant_1",
        product_handle: DIARY.handle,
        product_title: DIARY.title,
        quantity,
        unit_price: 450,
        total: 450 * quantity,
      },
    ],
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
        announcement: "Added. Subtotal ₹450.",
      },
    })

    expect(piece).toHaveBeenCalledWith(DIARY.handle)
    // The cart is made with its piece, so a refused first piece leaves no cart behind.
    expect(cart.create).toHaveBeenCalledWith(
      { region_id: "reg_india", items: [{ variant_id: "variant_1", quantity: 1 }] },
      { fields: expect.stringContaining("items.quantity") }
    )
    expect(cart.createLineItem).not.toHaveBeenCalled()
    expect(writeCartId).toHaveBeenCalledWith("cart_new")
    expect(refresh).toHaveBeenCalled()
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
      { fields: expect.stringContaining("items.quantity") }
    )
    expect(cart.create).not.toHaveBeenCalled()
    expect(writeCartId).toHaveBeenCalledWith("cart_open")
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
      { fields: expect.stringContaining("items.quantity") }
    )

    bag.mockResolvedValue({ id: "cart_open", lines: [], count: 0, subtotal: toPaise(0) })
    await addToBag(null, three)
    expect(cart.createLineItem).toHaveBeenCalledWith(
      "cart_open",
      { variant_id: "variant_1", quantity: 3 },
      { fields: expect.stringContaining("items.quantity") }
    )
  })

  it("adds one piece when the form carries no quantity, or one that is no count", async () => {
    for (const quantity of ["", "0", "-2", "1.5", "many", "11"]) {
      cart.create.mockClear()
      await addToBag(null, form({ handle: DIARY.handle, variant: "variant_1", quantity }))
      expect(cart.create).toHaveBeenCalledWith(
        { region_id: "reg_india", items: [{ variant_id: "variant_1", quantity: 1 }] },
        { fields: expect.stringContaining("items.quantity") }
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
  const three = {
    id: "cart_open",
    lines: [
      {
        id: "line_1",
        variantId: "variant_1",
        handle: DIARY.handle,
        title: DIARY.title,
        quantity: 3,
        unitPrice: toPaise(450),
        total: toPaise(1350),
      },
    ],
    count: 3,
    subtotal: toPaise(1350),
  }

  it("keeps a line at its quantity when the stall refuses a raise, and draws the page again", async () => {
    bag.mockResolvedValue(three)
    cart.updateLineItem.mockRejectedValue(
      new FetchError(customerMessage("insufficient_inventory"), "Bad Request", 400)
    )

    await expect(changeBagLine(form({ line: "line_1", quantity: "4" }))).resolves.toBeUndefined()
    expect(cart.updateLineItem).toHaveBeenCalledWith(
      "cart_open",
      "line_1",
      { quantity: 4 },
      { fields: "id" }
    )
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("lets any other failure reach the error page", async () => {
    bag.mockResolvedValue(three)
    cart.updateLineItem.mockRejectedValue(new TypeError("fetch failed"))

    await expect(changeBagLine(form({ line: "line_1", quantity: "4" }))).rejects.toThrow(
      "fetch failed"
    )
    expect(refresh).not.toHaveBeenCalled()
  })
})
