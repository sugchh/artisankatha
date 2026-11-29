import { describe, expect, it } from "vitest"

import { MENU_NAV } from "@/components/layout/navigation"

import { currentNavItem } from "./current-nav"

// The navigation's current item (05 §7.22, ADR-148, ADR-152): the one item
// whose address the page is, read from the path and the query, so New in
// and Gifts under ₹1,000, which share /shop, are told apart, and a craft's
// page belongs to Crafts of India and a post to the Blog, while it is on.

const current = (address: string) => {
  const url = new URL(address, "http://storefront.test")
  return currentNavItem(MENU_NAV, url.pathname, url.searchParams)?.label ?? null
}

describe("currentNavItem", () => {
  it.skip("slice 41: marks the item whose page this is", () => {
    expect(current("/shop")).toBe("New in")
    expect(current("/shop/textiles")).toBe("Textiles")
    expect(current("/shop/home-and-living")).toBe("Home and living")
    expect(current("/shop/art")).toBe("Art")
    expect(current("/shop/jewellery")).toBe("Jewellery")
    expect(current("/crafts")).toBe("Crafts of India")
  })

  it.skip("slice 4: tells Gifts under ₹1,000 from New in by the price band, whatever else the address holds", () => {
    expect(current("/shop?price=under-1000")).toBe("Gifts under ₹1,000")
    expect(current("/shop?craft=kantha&price=under-1000&page=2")).toBe("Gifts under ₹1,000")
    expect(current("/shop?price=1000-2999")).toBe("New in")
    expect(current("/shop?sort=price_asc")).toBe("New in")
  })

  it.skip("slice 37: keeps a category's own item when the category is filtered by price", () => {
    expect(current("/shop/textiles?price=under-1000")).toBe("Textiles")
  })

  it.skip("slice 41: gives a craft's page to Crafts of India", () => {
    expect(current("/crafts/kantha")).toBe("Crafts of India")
  })

  it.skip("slice 70: gives the Blog's index, a topic of it and a post to the Blog (ADR-271)", () => {
    expect(current("/blog")).toBe("Blog")
    expect(current("/blog?topic=care&page=2")).toBe("Blog")
    expect(current("/blog/how-a-dokra-figure-is-cast")).toBe("Blog")
    expect(current("/blogs")).toBeNull()
  })

  it("marks nothing on a page the navigation does not name", () => {
    expect(current("/")).toBeNull()
    expect(current("/shop/sarees-of-the-week")).toBeNull()
    expect(current("/products/blue-kantha-stole")).toBeNull()
    expect(current("/search?q=kantha")).toBeNull()
    expect(current("/bag")).toBeNull()
    expect(current("/craftsman")).toBeNull()
  })
})
