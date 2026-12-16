import { describe, expect, it } from "vitest"

import {
  FOOTER_GROUPS,
  LEGAL_LINKS,
  // @ts-expect-error slice 70: the Blog's link joins while a post is published
  footerGroups,
  // @ts-expect-error slice 70: as above
  menuNav,
  // @ts-expect-error slice 70: as above
  primaryNav,
} from "./navigation"

// The old store's navigation.test.ts: the pages Razorpay's activation checks (contact, delivery,
// cancelling and refunds, terms, privacy) and those the E-Commerce Rules ask of a seller (its
// details and the grievance officer, on Help, and the grievance page) are each one link away on
// every page, and no link leads to image credits. Privacy comes with its page (slice 78), and the
// Blog's two cases wait for slice 70.
const footerLinks = [...FOOTER_GROUPS.flatMap((group) => group.links), ...LEGAL_LINKS]
const hrefs = footerLinks.map(
  ({ href }) => `${href.pathname ?? ""}${href.hash ? `#${href.hash}` : ""}`
)

describe("the footer's links", () => {
  it.each([
    ["contact, the seller's details and the grievance officer", "/help"],
    ["delivery, cancelling, returns and refunds", "/policies/delivery-and-returns"],
    ["cash on delivery", "/policies/cash-on-delivery"],
    ["the terms of sale", "/policies/terms"],
    ["grievance redressal", "/policies/grievance"],
  ])("reach %s at %s", (_, path) => {
    expect(hrefs).toContain(path)
  })

  it.skip("slice 78: reach privacy at /privacy", () => {
    expect(hrefs).toContain("/privacy")
  })

  it("leave the kinds of piece to the header's navigation, in two columns, Help and The stall", () => {
    expect(FOOTER_GROUPS.map((group) => group.heading)).toEqual(["Help", "The stall"])
    expect(hrefs).not.toContain("/shop/textiles")
  })

  it("lead to no image credits page", () => {
    for (const { label, href } of footerLinks) {
      expect(`${label} ${href.pathname ?? ""}`).not.toMatch(/credit/i)
    }
  })
})

// The Blog shows only while a post is published: its link joins
// the navigation after Crafts of India, the menu's rows in the same place,
// and the footer's The stall after Crafts of India, and leaves all three
// while it is off.
describe("the Blog's link", () => {
  const labels = (items: readonly { label: string }[]) => items.map((item) => item.label)
  const stall = (blogOn: boolean) =>
    labels(
      footerGroups(blogOn).find((group: { heading: string }) => group.heading === "The stall")
        ?.links ?? []
    )

  it.skip("slice 70: follows Crafts of India in the navigation and the footer while the Blog is on", () => {
    expect(labels(primaryNav(true))).toEqual([
      "New in",
      "Textiles",
      "Home and living",
      "Art",
      "Jewellery",
      "Crafts of India",
      "Blog",
      "Gifts under ₹1,000",
    ])
    expect(labels(menuNav(true))).toEqual([
      "New in",
      "Textiles",
      "Home and living",
      "Art",
      "Jewellery",
      "Blog",
      "Gifts under ₹1,000",
    ])
    expect(stall(true)).toEqual(["Crafts of India", "Blog", "About us"])
  })

  it.skip("slice 70: is nowhere while the Blog is off", () => {
    expect(labels(primaryNav(false))).not.toContain("Blog")
    expect(labels(menuNav(false))).not.toContain("Blog")
    expect(stall(false)).toEqual(["Crafts of India", "About us"])
  })
})
