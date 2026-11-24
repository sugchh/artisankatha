import { describe, expect, it } from "vitest"
import { cartCookie, isCartId, quantityIn, toBag } from "./bag"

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
  it("keeps the cart's id, and says how many of a variant the bag holds", () => {
    const bag = toBag({ id: "cart_01", items: [{ variant_id: "variant_01", quantity: 2 }] })

    expect(bag.id).toBe("cart_01")
    expect(quantityIn(bag, "variant_01")).toBe(2)
    expect(quantityIn(bag, "variant_02")).toBe(0)
    expect(quantityIn(null, "variant_01")).toBe(0)
  })
})
