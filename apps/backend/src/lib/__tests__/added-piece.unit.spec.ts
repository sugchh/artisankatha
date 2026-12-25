import { findIndianState, toPaise, type RateBp } from "@artisankatha/shared"

import { whyNotAdded, type AddedPiece, type JoinedOrder } from "../added-piece"

// The store's own (ADR 0208): what Edit order takes in as another piece of an order, and its words for
// what it doesn't. Apparel is taxed at 5% while a piece costs at most ₹2,625, and at 18% above that
// (ADR 0117).

const [BENGAL, MAHARASHTRA] = [findIndianState("in-wb")!, findIndianState("in-mh")!]

const saree = (more: Partial<AddedPiece> = {}): AddedPiece => ({
  ...{ gst_rate_class: "apparel_threshold", cod_eligible: true, price_paise: toPaise(1499) },
  ...more,
})
/** An order paid online for a delivery in West Bengal, which was charged at 5% unless a case says. */
const order = (more: Partial<JoinedOrder> = {}): JoinedOrder => ({
  placed_at: new Date("2026-12-24T06:30:00Z"),
  payment_method: "razorpay",
  charged: { rate_bp: 500 as RateBp, supply: "intra_state" },
  ...{ stock: BENGAL, delivery: BENGAL },
  ...more,
})
const at18 = { charged: { rate_bp: 1800 as RateBp, supply: "intra_state" } } as const

describe("another piece in an order", () => {
  it("goes in at the delivery's rate, or a lower one", () => {
    expect(whyNotAdded(saree(), order())).toBeNull()
    expect(whyNotAdded(saree({ gst_rate_class: "flat_3" }), order())).toBeNull()
    expect(whyNotAdded(saree({ price_paise: toPaise(2999) }), order(at18))).toBeNull()
    expect(whyNotAdded(saree(), order(at18))).toBeNull()
  })

  it("is refused at a higher rate, from the first paisa that lifts it there", () => {
    expect(whyNotAdded(saree({ price_paise: toPaise(2625) }), order())).toBeNull()
    expect(whyNotAdded(saree({ price_paise: toPaise(2625.01) }), order())).toBe(
      "This piece is taxed at 18%, and the order's delivery at 5%. Have the shopper order it on its own."
    )
    const jewellery = order({ charged: { rate_bp: 300 as RateBp, supply: "intra_state" } })
    expect(whyNotAdded(saree(), jewellery)).toContain("taxed at 5%, and the order's delivery at 3%")
  })

  it("is judged by the rates of the day the order was placed, so a later change of the law blocks nothing", () => {
    // The day before the first row of the table: only a look at that day finds none.
    const before = order({ placed_at: new Date("2025-09-21T06:30:00Z") })
    expect(() => whyNotAdded(saree(), before)).toThrow(
      "No GST rate for apparel_threshold on 2025-09-21"
    )
  })

  it("is refused without a GST rate class, whatever the order", () => {
    expect(whyNotAdded(saree({ gst_rate_class: null }), order(at18))).toBe(
      "This piece has no GST rate class, so the tax in its price can't be told. Pick one in Listing " +
        "details on the piece's page in Admin, then add it again."
    )
  })

  it("is refused once the address has moved to where GST is split another way, and not before", () => {
    const igst = { rate_bp: 500 as RateBp, supply: "inter_state" } as const
    expect(whyNotAdded(saree(), order({ delivery: MAHARASHTRA }))).toBe(
      "This order was charged CGST and SGST, as a delivery inside West Bengal is, and its address is in " +
        "Maharashtra now, so a new piece would be taxed another way. Have the shopper order it on its own."
    )
    expect(whyNotAdded(saree(), order({ charged: igst }))).toMatch(
      /^This order was charged IGST, as a delivery outside West Bengal is, .* in West Bengal now/
    )
    // From one state outside to another.
    const further = order({ charged: igst, delivery: findIndianState("in-ka")! })
    expect(whyNotAdded(saree(), further)).toBeNull()
  })

  it("is refused in an order that was charged no GST, or has no address", () => {
    expect(whyNotAdded(saree(), order({ charged: null }))).toBe(
      "This order was charged no GST, so no invoice could hold a new piece. Have the shopper order it " +
        "on its own."
    )
    expect(whyNotAdded(saree(), order({ delivery: null }))).toBe(
      "This order has no delivery address in India, so a new piece can't be taxed. Have the shopper " +
        "order it on its own."
    )
  })

  it("is refused in a cash order when it isn't sold with cash on delivery, before its rate is", () => {
    const online = saree({ cod_eligible: false, price_paise: toPaise(2999) })
    expect(whyNotAdded(online, order({ payment_method: "cod" }))).toBe(
      "This piece isn't sold with cash on delivery. Have the shopper order it on its own and pay online."
    )
    expect(whyNotAdded(saree({ cod_eligible: false }), order())).toBeNull()
    expect(whyNotAdded(saree(), order({ payment_method: "cod" }))).toBeNull()
  })
})
