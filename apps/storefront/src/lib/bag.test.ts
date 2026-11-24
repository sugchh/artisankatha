import { describe, expect, it } from "vitest"
import { askedQuantity, cartCookie, isCartId, lineOf, quantityIn, toBag } from "./bag"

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
