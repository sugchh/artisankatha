import {
  BUSINESS,
  percentFromRateBp,
  rateAndSupplyOf,
  rateBpFromPercent,
  toPaise,
  type AddressLike,
} from "@artisankatha/shared"

import { seededRandom } from "../../../lib/__tests__/seeded-random"
import {
  invoiceSnapshot,
  type InvoiceSource,
  type InvoiceSourceItem,
  type SourceTaxLine,
} from "../snapshot"

// The invoice's snapshot from its order (04 C.4, C.8 item 5; 03 §2.8): each
// line's tax-inclusive total in paise, split into its taxable value and its
// CGST and SGST or IGST, shipping a line of its own, and the residual of the
// per-line rounding put on the largest line, so the lines always add up to
// the paise the order charged. The seam is the pure function; the booted
// suite (integration-tests/http/invoicing.spec.ts) runs the same property
// over orders placed through the store.

const KOLKATA: AddressLike = {
  first_name: "Asha",
  last_name: "Sen",
  address_1: "12 Lake Road",
  address_2: "Southern Avenue",
  landmark: "Opposite the lake",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
  phone: "+919876543210",
}

const PUNE: AddressLike = {
  ...KOLKATA,
  address_1: "4 Prabhat Road",
  address_2: "Deccan Gymkhana",
  landmark: null,
  city: "Pune",
  province: "in-mh",
  postal_code: "411004",
}

const intra = (percent: number): SourceTaxLine[] => [
  { code: "CGST", rate_bp: rateBpFromPercent(percent / 2) },
  { code: "SGST", rate_bp: rateBpFromPercent(percent / 2) },
]
const inter = (percent: number): SourceTaxLine[] => [
  { code: "IGST", rate_bp: rateBpFromPercent(percent) },
]

const item = (overrides: Partial<InvoiceSourceItem> = {}): InvoiceSourceItem => ({
  item_id: "ordli_1",
  description: "Ivory Garden Kantha Saree",
  included: ["One saree. Blouse piece not included."],
  sku: "KANTHA-SAR-001",
  hsn: "5208",
  generic_name: "Saree",
  net_quantity: "5.5 m",
  quantity: 1,
  unit_price: 1499,
  total: 1499,
  tax_lines: intra(5),
  ...overrides,
})

const source = (overrides: Partial<InvoiceSource> = {}): InvoiceSource => ({
  order_id: "order_1",
  display_id: 1042,
  payment_method: "razorpay",
  total: 1598,
  items: [item()],
  shipping: { total: 99, tax_lines: intra(5) },
  billing_address: KOLKATA,
  shipping_address: KOLKATA,
  ...overrides,
})

describe("invoiceSnapshot", () => {
  it("splits a ₹1,499 piece at 5% with a 12.5% promotion and ₹99 delivery into CGST and SGST, summing to the charged paise", () => {
    // ₹1,499 less 12.5% is ₹1,311.625, plus ₹99 delivery: ₹1,410.625 in
    // Medusa's totals, 1,41,063 paise charged (ADR-13).
    const snapshot = invoiceSnapshot(
      source({ total: 1410.625, items: [item({ total: 1311.625 })] })
    )

    expect(snapshot.lines).toEqual([
      {
        item_id: "ordli_1",
        description: "Ivory Garden Kantha Saree",
        included: ["One saree. Blouse piece not included."],
        sku: "KANTHA-SAR-001",
        hsn: "5208",
        generic_name: "Saree",
        net_quantity: "5.5 m",
        quantity: 1,
        mrp_paise: 149900,
        line_total_paise: 131163,
        taxable_paise: 124917,
        rate_bp: 500,
        cgst_paise: 3123,
        sgst_paise: 3123,
        igst_paise: 0,
      },
    ])
    expect(snapshot.shipping).toEqual({
      description: "Delivery",
      hsn: "5208",
      quantity: 1,
      line_total_paise: 9900,
      taxable_paise: 9429,
      rate_bp: 500,
      cgst_paise: 235,
      sgst_paise: 236,
      igst_paise: 0,
    })
    expect(snapshot.totals).toEqual({
      taxable_paise: 134346,
      cgst_paise: 3358,
      sgst_paise: 3359,
      igst_paise: 0,
      total_paise: 141063,
    })
    expect(snapshot.supply_type).toBe("intra_state")
  })

  it("charges one IGST amount per line when the place of supply is another state", () => {
    const snapshot = invoiceSnapshot(
      source({
        shipping_address: PUNE,
        billing_address: PUNE,
        items: [item({ tax_lines: inter(5) })],
        shipping: { total: 99, tax_lines: inter(5) },
      })
    )

    expect(snapshot.supply_type).toBe("inter_state")
    expect(snapshot.place_of_supply_code).toBe("27")
    expect(snapshot.lines[0]).toMatchObject({
      line_total_paise: 149900,
      taxable_paise: 142762,
      rate_bp: 500,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: 7138,
    })
    expect(snapshot.totals.igst_paise).toBe(7138 + 471)
  })

  it("puts the residual of the per-line rounding on the largest line", () => {
    // Two lines of ₹100.005 each round up to 10,001 paise, while the order's
    // ₹200.01 is 20,001 paise: the paise too many comes off the first of the
    // two largest lines.
    const snapshot = invoiceSnapshot(
      source({
        total: 200.01,
        items: [
          item({ total: 100.005 }),
          item({ item_id: "ordli_2", sku: "KANTHA-SAR-002", total: 100.005 }),
        ],
        shipping: null,
      })
    )

    expect(snapshot.lines.map((line) => line.line_total_paise)).toEqual([10000, 10001])
    expect(snapshot.totals.total_paise).toBe(20001)
  })

  it("leaves out a delivery charged nothing", () => {
    const snapshot = invoiceSnapshot(
      source({ total: 1499, shipping: { total: 0, tax_lines: intra(5) } })
    )
    expect(snapshot.shipping).toBeNull()
    expect(snapshot.totals.total_paise).toBe(149900)
  })

  it("names the seller from the business record and the buyer from the billing address, with state names and GST state codes", () => {
    const snapshot = invoiceSnapshot(source())

    expect(snapshot.seller).toEqual({
      legal_name: BUSINESS.legal_name,
      trade_name: BUSINESS.trade_name,
      gstin: BUSINESS.gstin,
      address_lines: [
        BUSINESS.registered_address.line1,
        `${BUSINESS.registered_address.city}, West Bengal ${BUSINESS.registered_address.postal_code}`,
      ],
      state_name: "West Bengal",
      state_code: "19",
      maker_line: BUSINESS.legal_maker_line,
      support: {
        email: BUSINESS.support.email,
        phone: BUSINESS.support.phone,
        hours: BUSINESS.support.hours,
      },
      grievance_officer: BUSINESS.grievance_officer,
    })
    expect(snapshot.buyer).toEqual({
      name: "Asha Sen",
      address_lines: [
        "12 Lake Road",
        "Southern Avenue",
        "Opposite the lake",
        "Kolkata, West Bengal 700029",
      ],
      phone: "+91 98765 43210",
      state_name: "West Bengal",
      state_code: "19",
    })
    expect(snapshot.delivery_address).toBeNull()
    expect(snapshot.place_of_supply_code).toBe("19")
    expect(snapshot.reverse_charge).toBe(false)
    expect(snapshot.order_display_id).toBe(1042)
    expect(snapshot.payment_method).toBe("razorpay")
  })

  it("keeps the delivery address apart when it differs from the billing address, and the place of supply follows the delivery", () => {
    const snapshot = invoiceSnapshot(
      source({
        billing_address: KOLKATA,
        shipping_address: PUNE,
        items: [item({ tax_lines: inter(5) })],
        shipping: { total: 99, tax_lines: inter(5) },
      })
    )

    expect(snapshot.buyer.state_code).toBe("19")
    expect(snapshot.delivery_address).toEqual({
      name: "Asha Sen",
      address_lines: ["4 Prabhat Road", "Deccan Gymkhana", "Pune, Maharashtra 411004"],
      phone: "+91 98765 43210",
      state_name: "Maharashtra",
      state_code: "27",
    })
    expect(snapshot.place_of_supply_code).toBe("27")
  })

  it("names the delivery's party beside the buyer when only its phone number differs", () => {
    const { buyer, delivery_address } = invoiceSnapshot(
      source({ shipping_address: { ...KOLKATA, phone: "+919812345678" } })
    )
    expect(buyer.phone).toBe("+91 98765 43210")
    expect(delivery_address).toEqual({
      name: "Asha Sen",
      address_lines: [
        "12 Lake Road",
        "Southern Avenue",
        "Opposite the lake",
        "Kolkata, West Bengal 700029",
      ],
      phone: "+91 98123 45678",
      state_name: "West Bengal",
      state_code: "19",
    })
  })

  it("refuses an order it cannot invoice truthfully", () => {
    // A piece without tax lines: the store sells nothing at 0%.
    expect(() => invoiceSnapshot(source({ items: [item({ tax_lines: [] })] }))).toThrow(/tax lines/)
    // A delivery charged without tax lines.
    expect(() => invoiceSnapshot(source({ shipping: { total: 99, tax_lines: [] } }))).toThrow(
      /tax lines/
    )
    // A delivery state the table cannot place (ADR-84).
    expect(() =>
      invoiceSnapshot(source({ shipping_address: { ...KOLKATA, province: "Atlantis" } }))
    ).toThrow(/state/)
    // A line taxed both inside and across a state line.
    expect(() =>
      invoiceSnapshot(source({ items: [item({ tax_lines: [...intra(5), ...inter(5)] })] }))
    ).toThrow(/tax lines/)
    // CGST and SGST at different rates.
    expect(() =>
      invoiceSnapshot(
        source({
          items: [
            item({
              tax_lines: [
                { code: "CGST", rate_bp: rateBpFromPercent(2.5) },
                { code: "SGST", rate_bp: rateBpFromPercent(9) },
              ],
            }),
          ],
        })
      )
    ).toThrow(/tax lines/)
    // Lines taxed as two different supplies.
    expect(() => invoiceSnapshot(source({ shipping: { total: 99, tax_lines: inter(5) } }))).toThrow(
      /supply/
    )
    // Lines that do not add up to the order's total by more than rounding.
    expect(() => invoiceSnapshot(source({ total: 1600 }))).toThrow(/add up/)
  })

  // The store's own case: delivery's HSN is the piece's at the rate delivery was charged, so a
  // delivery charged at a rate none of its pieces has states no HSN and is refused.
  it("refuses delivery taxed at a rate none of the order's pieces has", () => {
    expect(() =>
      invoiceSnapshot(source({ shipping: { total: 99, tax_lines: intra(18) } }))
    ).toThrow("Order order_1's delivery was taxed at 18%, the rate of none of its pieces")
  })

  // The store's own case (ADR 0192): Edit order took out the piece whose rate the delivery had taken.
  it("states the delivery at the highest rate of what the parcel carries once the piece at its own rate was taken out, at the price that was paid", () => {
    const left = [item(), item({ item_id: "ordli_2", total: 499, tax_lines: intra(3) })]
    const order = { items: left, total: 1499 + 499 + 99 }
    const shipping = { total: 99, tax_lines: intra(18) }
    const edited = invoiceSnapshot(source({ ...order, shipping, taken_out: [intra(18)] }))
    // ₹99 with 5% in it, as if the parcel had been that from the start.
    expect(edited.shipping).toMatchObject({
      ...{ line_total_paise: 9_900, taxable_paise: 9_429, rate_bp: 500, hsn: "5208" },
      ...{ cgst_paise: 235, sgst_paise: 236, igst_paise: 0 },
    })
    expect(edited).toEqual(
      invoiceSnapshot(source({ ...order, shipping: { total: 99, tax_lines: intra(5) } }))
    )
    // A piece of another rate that was taken out explains nothing.
    expect(() => invoiceSnapshot(source({ ...order, shipping, taken_out: [intra(3)] }))).toThrow(
      "Order order_1's delivery was taxed at 18%, the rate of none of its pieces"
    )
  })

  // The store's own case (ADR 0192): Admin's Edit shipping address across the seller's state line.
  it("refuses an order whose address has crossed the line that its GST was charged by, and takes one inside it", () => {
    const why = (tax: string, where: string, now: string) =>
      `Order #1042 was charged ${tax}, as a delivery ${where} West Bengal is, and its address is in ${now} now. No invoice could state both, so it isn't shipped. “An order that Create shipment refuses” in deploy/README.md says what to do.`
    expect(() => invoiceSnapshot(source({ shipping_address: PUNE }))).toThrow(
      why("CGST and SGST", "inside", "Maharashtra")
    )
    const away = {
      items: [item({ tax_lines: inter(5) })],
      shipping: { total: 99, tax_lines: inter(5) },
    }
    expect(() => invoiceSnapshot(source(away))).toThrow(why("IGST", "outside", "West Bengal"))
    const BENGALURU = { ...PUNE, city: "Bengaluru", province: "in-ka", postal_code: "560001" }
    expect(
      invoiceSnapshot(source({ ...away, shipping_address: BENGALURU })).place_of_supply_code
    ).toBe("29")
  })

  // The store's own case: the learner's development orders from before lesson 109 carry no tax
  // lines, and the operator's script says which line and which order, and why.
  it("names the line and the order charged no GST, as an order placed before GST was", () => {
    expect(() =>
      invoiceSnapshot(
        source({ items: [item({ description: "Indigo Kantha Stole", tax_lines: [] })] })
      )
    ).toThrow(
      "Indigo Kantha Stole in order #1042 has no tax lines: the order was charged no GST, as one placed before the store charged GST was, so it has no invoice to write"
    )
    expect(() => invoiceSnapshot(source({ shipping: { total: 99, tax_lines: [] } }))).toThrow(
      "The delivery in order #1042 has no tax lines"
    )
  })
})

// The store's own cases (ADR 0192): money given back before the invoice, as for goodwill, lowers the
// order's total and leaves its lines as they were (Medusa's credit lines). The invoice states what the
// order comes to, so no credit note follows it.
describe("an invoice after money was given back", () => {
  const lineTotals = (changes: Partial<InvoiceSource>) => {
    const { lines, shipping, totals } = invoiceSnapshot(source(changes))
    return {
      lines: lines.map((line) => line.line_total_paise),
      delivery: shipping?.line_total_paise ?? null,
      total: totals.total_paise,
    }
  }
  const twoPieces = [
    item({ item_id: "ordli_1", total: 1499 }),
    item({ item_id: "ordli_2", total: 999, unit_price: 999 }),
  ]

  it("takes it off the piece, whose tax is then that of what is left, and leaves the delivery", () => {
    const { lines, shipping, totals } = invoiceSnapshot(source({ total: 1398, credited: 200 }))
    expect(lines[0]).toMatchObject({
      line_total_paise: 129_900,
      taxable_paise: 123_714,
      cgst_paise: 3_093,
      sgst_paise: 3_093,
      mrp_paise: 149_900,
    })
    expect(shipping).toMatchObject({ line_total_paise: 9_900 })
    expect(totals.total_paise).toBe(139_800)
  })

  it("shares it over the pieces in proportion, to the paisa, and takes from the delivery only what they haven't left", () => {
    // ₹200 over ₹1,499 and ₹999 is ₹120.016 and ₹79.984.
    expect(lineTotals({ items: twoPieces, total: 2397, credited: 200 })).toEqual({
      ...{ lines: [137_898, 91_902], delivery: 9_900, total: 239_700 },
    })
    // A discount's fractions of a paisa: 1,311.625 and 99, less 100.
    expect(
      lineTotals({ items: [item({ total: 1311.625 })], total: 1310.625, credited: 100 })
    ).toEqual({ lines: [121_163], delivery: 9_900, total: 131_063 })
  })

  it("is refused when nothing is left of the pieces' price, since the order was refunded", () => {
    for (const [total, credited] of [
      [0, 1598],
      [99, 1499],
    ] as const) {
      expect(() => invoiceSnapshot(source({ total, credited }))).toThrow(
        "Order #1042 was refunded, and a refunded order is never invoiced"
      )
    }
  })

  it("still refuses lines that don't add up once it is taken off", () => {
    expect(() => invoiceSnapshot(source({ total: 1398, credited: 199 }))).toThrow(/add up/)
  })
})

// What Medusa's totals hold for a tax-inclusive line after a promotion: a
// percentage off, or a fixed amount spread over the lines, either of which
// can leave fractions of a paise (ADR-13).
const PERCENT_OFF = [0, 5, 10, 12.5, 15, 33.3]

describe("the invoice sum property", () => {
  it("adds the lines up to the charged paise, each line's parts to its total, on every random order", () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      const { int, pick } = seededRandom(seed)
      const interState = pick([false, true])
      const promotion = pick(["none", "percentage", "fixed"] as const)
      const percent = pick(PERCENT_OFF)
      const count = int(1, 4)
      const prices = Array.from({ length: count }, () => int(150, 60000))
      const quantities = Array.from({ length: count }, () => int(1, 3))
      const gross = prices.reduce((sum, price, index) => sum + price * quantities[index]!, 0)
      const fixedOff = Math.min(int(1, 500), gross - 1)

      const items = prices.map((price, index): InvoiceSourceItem => {
        const lineGross = price * quantities[index]!
        const total =
          promotion === "percentage"
            ? lineGross * (1 - percent / 100)
            : promotion === "fixed"
              ? lineGross - (fixedOff * lineGross) / gross
              : lineGross
        const rate = pick([5, 18])
        return item({
          sku: `KANTHA-SAR-${String(index + 1).padStart(3, "0")}`,
          quantity: quantities[index]!,
          unit_price: price,
          total,
          tax_lines: interState ? inter(rate) : intra(rate),
        })
      })
      const shippingRate = Math.max(
        ...items.map((line) => percentFromRateBp(rateAndSupplyOf(line.tax_lines).rate_bp))
      )
      const shippingTotal = pick([0, 99])
      const total = items.reduce((sum, line) => sum + line.total, 0) + shippingTotal
      const address = interState ? PUNE : KOLKATA

      const snapshot = invoiceSnapshot(
        source({
          total,
          items,
          shipping: {
            total: shippingTotal,
            tax_lines: interState ? inter(shippingRate) : intra(shippingRate),
          },
          billing_address: address,
          shipping_address: address,
        })
      )

      const lines = [...snapshot.lines, ...(snapshot.shipping ? [snapshot.shipping] : [])]
      const context = `seed ${seed}`
      expect([context, lines.reduce((sum, line) => sum + line.line_total_paise, 0)]).toEqual([
        context,
        toPaise(total),
      ])
      expect([context, snapshot.totals.total_paise]).toEqual([context, toPaise(total)])
      for (const line of lines) {
        const tax = line.cgst_paise + line.sgst_paise + line.igst_paise
        expect([context, line.taxable_paise + tax]).toEqual([context, line.line_total_paise])
        if (interState) {
          expect([context, line.cgst_paise, line.sgst_paise]).toEqual([context, 0, 0])
        } else {
          expect([context, line.igst_paise, line.cgst_paise]).toEqual([
            context,
            0,
            Math.floor(tax / 2),
          ])
        }
      }
      // Only the one largest line can differ from its own rounded total.
      const moved = snapshot.lines.filter(
        (line, index) => line.line_total_paise !== toPaise(items[index]!.total)
      )
      expect([context, moved.length <= 1]).toEqual([context, true])
      for (const key of ["taxable_paise", "cgst_paise", "sgst_paise", "igst_paise"] as const) {
        expect([context, snapshot.totals[key]]).toEqual([
          context,
          lines.reduce((sum, line) => sum + line[key], 0),
        ])
      }
    }
  })
})
