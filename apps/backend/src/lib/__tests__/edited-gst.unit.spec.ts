import { whyAnotherGstRate, type EditedLine } from "../edited-gst"

// The store's own (ADR 0173): an edit that would move a piece to another GST rate. Apparel is taxed at
// 5% while a piece costs at most ₹2,625 after its discount, and at 18% above that (ADR 0117).

const PLACED = new Date("2026-12-24T06:30:00Z")

/** So many pieces at a price, with this taken off them together. */
const pieces = (quantity: number, unit_price: number, off = 0): EditedLine["bought"] => ({
  ...{ quantity, unit_price },
  adjustments: off === 0 ? [] : [{ amount: off }],
})
const why = (
  bought: EditedLine["bought"],
  edited: EditedLine["edited"],
  gst_rate_class: EditedLine["gst_rate_class"] = "apparel_threshold",
  placedAt = PLACED
) => whyAnotherGstRate({ name: "Kantha saree", gst_rate_class, bought, edited }, placedAt)

describe("an edit that would move a piece to another GST rate", () => {
  it("is refused when an added piece at the full price lifts what each costs past the limit", () => {
    // ₹400 off one of ₹2,999 leaves ₹2,599. Two of them have the same ₹400 off.
    expect(why(pieces(1, 2999, 400), pieces(2, 2999, 400))).toBe(
      "With 2 of them, each Kantha saree would cost ₹2,799, which is taxed at 18%. This order was " +
        "placed with 5% GST on it, and an edit doesn't change that, so its invoice would be wrong. " +
        "Nothing was saved. Leave this piece as it was bought, and have the shopper order the others " +
        "in an order of their own."
    )
  })

  it("is refused at the first paisa past the limit, and not before", () => {
    expect(why(pieces(1, 2625), pieces(1, 2625.01))).toContain("₹2,625.01, which is taxed at 18%")
    expect(why(pieces(1, 2000), pieces(1, 2625))).toBeNull()
  })

  it("is refused the other way too, when a price sent with the number brings a piece under the limit", () => {
    expect(why(pieces(1, 2999), pieces(2, 2500))).toMatch(
      /^With 2 of them, each Kantha saree would cost ₹2,500, which is taxed at 5%\. .* with 18% GST/
    )
    // A price that its discount is larger than: the piece costs nothing.
    expect(why(pieces(1, 2999, 100), pieces(1, 50, 100))).toContain("cost ₹0, which is taxed at 5%")
  })

  it("isn't there while what a piece costs stays on its side of the limit", () => {
    expect(why(pieces(1, 2999, 800), pieces(4, 2999, 1600))).toBeNull()
    expect(why(pieces(1, 3500, 400), pieces(3, 3500, 400))).toBeNull()
  })

  it("isn't there when the number goes back to what it was, or down: a piece keeps its part of the discount", () => {
    expect(why(pieces(1, 2999, 400), pieces(1, 2999, 400))).toBeNull()
    expect(why(pieces(3, 2999, 1200), pieces(1, 2999, 400))).toBeNull()
    // Each costs ₹2,625.005, half a paisa past the limit. A float makes 2625.0049999999997 of the four.
    expect(why(pieces(4, 2710.39, 341.54), pieces(3, 2710.39, 256.155))).toBeNull()
  })

  it("isn't there for a class with one rate, a piece with no class, or a piece that is taken out", () => {
    const [bought, edited] = [pieces(1, 2999, 400), pieces(2, 2999, 400)]
    expect(why(bought, edited, "flat_5")).toBeNull()
    expect(why(bought, edited, "flat_18")).toBeNull()
    expect(why(bought, edited, null)).toBeNull()
    // Bought at 18%, and nothing is left of it to have a price.
    expect(why(pieces(1, 2999), pieces(0, 2999))).toBeNull()
  })

  it("is judged by the rates of the day the order was placed, so a later change of the law blocks nothing", () => {
    // The day before the first row of the table: only a look at that day finds none.
    const before = new Date("2025-09-21T06:30:00Z")
    expect(() =>
      why(pieces(1, 2999, 400), pieces(2, 2999, 400), "apparel_threshold", before)
    ).toThrow("No GST rate for apparel_threshold on 2025-09-21")
  })
})
