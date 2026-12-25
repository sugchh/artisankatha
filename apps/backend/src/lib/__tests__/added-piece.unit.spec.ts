import { findIndianState, gstTaxLines, toPaise, type RateBp } from "@artisankatha/shared"

import { taxOfAddedPiece, type AddedPiece, type JoinedOrder } from "../added-piece"

// The store's own (ADR 0208): what Edit order takes in as another piece of an order, at which rate, and
// its words for what it doesn't take. Apparel is taxed at 5% while a piece costs at most ₹2,625, and at
// 18% above that (ADR 0117).

const [BENGAL, MAHARASHTRA, KARNATAKA] = [
  findIndianState("in-wb")!,
  findIndianState("in-mh")!,
  findIndianState("in-ka")!,
]
const [AT_3, AT_5, AT_18] = [300, 500, 1800] as RateBp[] as [RateBp, RateBp, RateBp]

const saree = (more: Partial<AddedPiece> = {}): AddedPiece => ({
  ...{ gst_rate_class: "apparel_threshold", cod_eligible: true, price_paise: toPaise(1499) },
  ...more,
})
/** An order paid online for a delivery in West Bengal, which was charged at 5% unless a case says. */
const order = (more: Partial<JoinedOrder> = {}): JoinedOrder => ({
  placed_at: new Date("2026-12-24T06:30:00Z"),
  payment_method: "razorpay",
  charged: { rate_bp: AT_5, supply: "intra_state" },
  ...{ stock: BENGAL, delivery: BENGAL },
  ...more,
})
const chargedAt = (rate_bp: RateBp) => order({ charged: { rate_bp, supply: "intra_state" } })
const tax = (piece: AddedPiece, joined = order()) => taxOfAddedPiece(piece, joined)

describe("another piece in an order", () => {
  it("is taxed at its own rate, while that is the delivery's or a lower one", () => {
    expect(tax(saree())).toEqual(gstTaxLines(AT_5, "intra_state"))
    expect(tax(saree({ gst_rate_class: "flat_3" }))).toEqual(gstTaxLines(AT_3, "intra_state"))
    expect(tax(saree(), chargedAt(AT_18))).toEqual(gstTaxLines(AT_5, "intra_state"))
    const dear = saree({ price_paise: toPaise(2999) })
    expect(tax(dear, chargedAt(AT_18))).toEqual(gstTaxLines(AT_18, "intra_state"))
  })

  it("is refused at a higher rate, from the first paisa that lifts it there", () => {
    expect(tax(saree({ price_paise: toPaise(2625) }))).toEqual(gstTaxLines(AT_5, "intra_state"))
    expect(() => tax(saree({ price_paise: toPaise(2625.01) }))).toThrow(
      "This piece is taxed at 18%, and the order's delivery at 5%. Have the shopper order it on its own."
    )
    expect(() => tax(saree(), chargedAt(AT_3))).toThrow(
      "taxed at 5%, and the order's delivery at 3%."
    )
  })

  it("is judged by the rates of the day the order was placed, so a later change of the law blocks nothing", () => {
    // The day before the first row of the table: only a look at that day finds none.
    const before = order({ placed_at: new Date("2025-09-21T06:30:00Z") })
    expect(() => tax(saree(), before)).toThrow("No GST rate for apparel_threshold on 2025-09-21")
  })

  it("is refused without a GST rate class, whatever the order", () => {
    expect(() => tax(saree({ gst_rate_class: null }), chargedAt(AT_18))).toThrow(
      "This piece has no GST rate class, so the tax in its price can't be told. Pick one in Listing " +
        "details on the piece's page in Admin, then add it again."
    )
  })

  it("is refused once the address has moved to where GST is split another way, and not before", () => {
    const igst = { rate_bp: AT_5, supply: "inter_state" } as const
    expect(() => tax(saree(), order({ delivery: MAHARASHTRA }))).toThrow(
      "This order was charged CGST and SGST, as a delivery inside West Bengal is, and its address is in " +
        "Maharashtra now, so a new piece would be taxed another way. Have the shopper order it on its own."
    )
    expect(() => tax(saree(), order({ charged: igst }))).toThrow(
      /^This order was charged IGST, as a delivery outside West Bengal is, .* in West Bengal now/
    )
    // From one state outside to another, or not at all.
    expect(tax(saree(), order({ charged: igst, delivery: KARNATAKA }))).toEqual(
      gstTaxLines(AT_5, "inter_state")
    )
  })

  it("is refused in an order that was charged no GST, or has no address", () => {
    expect(() => tax(saree(), order({ charged: null }))).toThrow(
      "This order was charged no GST, so no invoice could hold a new piece. Have the shopper order it " +
        "on its own."
    )
    expect(() => tax(saree(), order({ delivery: null }))).toThrow(
      "This order has no delivery address in India, so a new piece can't be taxed. Have the shopper " +
        "order it on its own."
    )
  })

  it("is refused in a cash order when it isn't sold with cash on delivery, before its rate is", () => {
    const online = saree({ cod_eligible: false, price_paise: toPaise(2999) })
    expect(() => tax(online, order({ payment_method: "cod" }))).toThrow(
      "This piece isn't sold with cash on delivery. Have the shopper order it on its own and pay online."
    )
    expect(tax(saree({ cod_eligible: false }))).toHaveLength(2)
    expect(tax(saree(), order({ payment_method: "cod" }))).toHaveLength(2)
  })
})
