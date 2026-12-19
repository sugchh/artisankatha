import {
  rateBpFromPercent,
  type AddressLike,
  type Paise,
  type SupplyType,
} from "@artisankatha/shared"

import { creditNoteSnapshot } from "../credit-note"
import {
  invoiceSnapshot,
  type InvoiceSource,
  type InvoiceSourceItem,
  type SourceTaxLine,
} from "../snapshot"

// A credit note's lines (04 C.4, D.4 `invoice-credit-note`; 03 §3.2.4): what
// it takes back of its invoice, line by line at each line's own HSN and
// rate, split into taxable value and tax as the invoice split it, and adding
// up to the amount it credits. The seam is the pure function; the booted
// suite (integration-tests/http/credit-note.spec.ts) issues them for
// refunds and returns made through Admin.

const paise = (value: number) => value as Paise

const KOLKATA: AddressLike = {
  first_name: "Asha",
  last_name: "Sen",
  address_1: "12 Lake Road",
  address_2: "Southern Avenue",
  landmark: null,
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
  phone: "+919876543210",
}

const taxes = (percent: number, supply: SupplyType = "intra_state"): SourceTaxLine[] =>
  supply === "intra_state"
    ? [
        { code: "CGST", rate_bp: rateBpFromPercent(percent / 2) },
        { code: "SGST", rate_bp: rateBpFromPercent(percent / 2) },
      ]
    : [{ code: "IGST", rate_bp: rateBpFromPercent(percent) }]

const item = (overrides: Partial<InvoiceSourceItem> = {}): InvoiceSourceItem => ({
  item_id: "ordli_saree",
  description: "Ivory Garden Kantha Saree",
  included: [],
  sku: "KANTHA-SAR-001",
  hsn: "5208",
  generic_name: "Saree",
  net_quantity: "5.5 m",
  quantity: 1,
  unit_price: 1499,
  total: 1499,
  tax_lines: taxes(5),
  ...overrides,
})

const invoice = (overrides: Partial<InvoiceSource> = {}) =>
  invoiceSnapshot({
    order_id: "order_1",
    display_id: 1042,
    payment_method: "razorpay",
    total: 1598,
    items: [item()],
    shipping: { total: 99, tax_lines: taxes(5) },
    billing_address: KOLKATA,
    shipping_address: KOLKATA,
    ...overrides,
  })

describe("creditNoteSnapshot", () => {
  it("credits the whole invoice, line for line, for a refund of all that was charged", () => {
    const issued = invoice()

    const note = creditNoteSnapshot(issued, [], {
      kind: "refund",
      amount_paise: paise(159_800),
      returned: {},
    })

    expect(note).toEqual({
      lines: [
        {
          item_id: "ordli_saree",
          description: "Ivory Garden Kantha Saree",
          hsn: "5208",
          quantity: 0,
          line_total_paise: 149_900,
          taxable_paise: 142_762,
          rate_bp: 500,
          cgst_paise: 3_569,
          sgst_paise: 3_569,
          igst_paise: 0,
        },
      ],
      shipping: {
        description: "Delivery",
        hsn: "5208",
        quantity: 1,
        line_total_paise: 9_900,
        taxable_paise: 9_429,
        rate_bp: 500,
        cgst_paise: 235,
        sgst_paise: 236,
        igst_paise: 0,
      },
      totals: {
        taxable_paise: 152_191,
        cgst_paise: 3_804,
        sgst_paise: 3_805,
        igst_paise: 0,
        total_paise: 159_800,
      },
    })
  })

  // A saree at 5% and two wall hangings at 18%, with ₹99 of delivery at
  // the higher of their rates.
  const twoPieces = () =>
    invoice({
      total: 1499 + 2 * 399 + 99,
      items: [
        item(),
        item({
          item_id: "ordli_hanging",
          description: "Sabai wall hanging",
          sku: "SABAI-HNG-001",
          hsn: "4602",
          quantity: 2,
          unit_price: 399,
          total: 798,
          tax_lines: taxes(18),
        }),
      ],
      shipping: { total: 99, tax_lines: taxes(18) },
    })

  it("credits a refund after a return against the returned piece alone, at its own HSN and rate, with the pieces that came back", () => {
    // One wall hanging back, refunded less a ₹49 pickup fee.
    const note = creditNoteSnapshot(twoPieces(), [], {
      kind: "refund",
      amount_paise: paise(35_000),
      returned: { ordli_hanging: 1 },
    })

    expect(note?.lines).toEqual([
      {
        item_id: "ordli_hanging",
        description: "Sabai wall hanging",
        hsn: "4602",
        quantity: 1,
        line_total_paise: 35_000,
        taxable_paise: 29_661,
        rate_bp: 1800,
        cgst_paise: 2_669,
        sgst_paise: 2_670,
        igst_paise: 0,
      },
    ])
    expect(note?.shipping).toBeNull()
    expect(note?.totals.total_paise).toBe(35_000)
  })

  it("credits delivery with what a refund holds beyond the returned pieces", () => {
    // The saree back as damaged, refunded with the original delivery.
    const note = creditNoteSnapshot(twoPieces(), [], {
      kind: "refund",
      amount_paise: paise(149_900 + 9_900),
      returned: { ordli_saree: 1 },
    })

    expect(note?.lines.map((line) => [line.item_id, line.quantity, line.line_total_paise])).toEqual(
      [["ordli_saree", 1, 149_900]]
    )
    expect(note?.shipping).toMatchObject({ line_total_paise: 9_900, rate_bp: 1800 })
  })

  it("never takes back again what an earlier note of the invoice credited", () => {
    const issued = twoPieces()
    const first = creditNoteSnapshot(issued, [], {
      kind: "refund",
      amount_paise: paise(39_900),
      returned: { ordli_hanging: 1 },
    })!

    // The saree comes back later: the returns of the order now count both.
    const second = creditNoteSnapshot(issued, [first], {
      kind: "refund",
      amount_paise: paise(149_900),
      returned: { ordli_hanging: 1, ordli_saree: 1 },
    })

    expect(
      second?.lines.map((line) => [line.item_id, line.quantity, line.line_total_paise])
    ).toEqual([["ordli_saree", 1, 149_900]])
  })

  it("credits delivery, not the other pieces, with a later refund once the returned piece is credited in full", () => {
    const issued = twoPieces()
    const returned = { ordli_saree: 1 }
    const piece = creditNoteSnapshot(issued, [], {
      kind: "refund",
      amount_paise: paise(149_900),
      returned,
    })!

    // The original delivery, refunded on its own for a damaged piece.
    const delivery = creditNoteSnapshot(issued, [piece], {
      kind: "refund",
      amount_paise: paise(9_900),
      returned,
    })

    expect(delivery?.lines).toEqual([])
    expect(delivery?.shipping).toMatchObject({ line_total_paise: 9_900, rate_bp: 1800 })
  })

  it("shares a refund with nothing returned over the pieces by what each has left, then delivery", () => {
    const note = creditNoteSnapshot(twoPieces(), [], {
      kind: "refund",
      amount_paise: paise(10_000),
      returned: {},
    })

    // 10,000 paise over 1,49,900 and 79,800: 6,525.90 and 3,474.10.
    expect(note?.lines.map((line) => [line.item_id, line.quantity, line.line_total_paise])).toEqual(
      [
        ["ordli_saree", 0, 6_526],
        ["ordli_hanging", 0, 3_474],
      ]
    )
    expect(note?.shipping).toBeNull()
  })

  it("credits every piece and delivery when an order nobody paid for comes back whole, and nothing once a note has", () => {
    const issued = twoPieces()
    const returned = { ordli_saree: 1, ordli_hanging: 2 }

    const note = creditNoteSnapshot(issued, [], { kind: "unpaid_return", returned })

    expect(note?.lines.map((line) => [line.item_id, line.quantity, line.line_total_paise])).toEqual(
      [
        ["ordli_saree", 1, 149_900],
        ["ordli_hanging", 2, 79_800],
      ]
    )
    expect(note?.shipping?.line_total_paise).toBe(9_900)
    expect(note?.totals).toMatchObject({ total_paise: issued.totals.total_paise })
    expect(note?.totals).toEqual(issued.totals)
    expect(creditNoteSnapshot(issued, [note!], { kind: "unpaid_return", returned })).toBeNull()
  })

  it("credits only the pieces that came back, and not delivery, when part of an unpaid order returns", () => {
    const note = creditNoteSnapshot(twoPieces(), [], {
      kind: "unpaid_return",
      returned: { ordli_hanging: 1 },
    })

    expect(note?.lines.map((line) => [line.item_id, line.quantity, line.line_total_paise])).toEqual(
      [["ordli_hanging", 1, 39_900]]
    )
    expect(note?.shipping).toBeNull()
  })

  it("credits what the invoice has left, every piece and delivery, for an order cancelled in a later month, and nothing once a note has", () => {
    const issued = twoPieces()
    expect(creditNoteSnapshot(issued, [], { kind: "cancellation" })?.totals).toEqual(issued.totals)

    // ₹100 refunded before the cancellation: 6,526 and 3,474 paise of the pieces.
    const refunded = creditNoteSnapshot(issued, [], {
      kind: "refund",
      amount_paise: paise(10_000),
      returned: {},
    })!
    const note = creditNoteSnapshot(issued, [refunded], { kind: "cancellation" })

    expect(note?.lines.map((line) => [line.item_id, line.quantity, line.line_total_paise])).toEqual(
      [
        ["ordli_saree", 1, 143_374],
        ["ordli_hanging", 2, 76_326],
      ]
    )
    expect(note?.shipping?.line_total_paise).toBe(9_900)
    expect(note?.totals.total_paise).toBe(229_600)
    expect(creditNoteSnapshot(issued, [refunded, note!], { kind: "cancellation" })).toBeNull()
  })

  it("states one IGST amount per line across a state line", () => {
    const note = creditNoteSnapshot(
      invoice({
        shipping_address: { ...KOLKATA, city: "Mumbai", province: "in-mh", postal_code: "400001" },
        billing_address: null,
        items: [item({ tax_lines: taxes(5, "inter_state") })],
        shipping: { total: 99, tax_lines: taxes(5, "inter_state") },
      }),
      [],
      { kind: "refund", amount_paise: paise(149_900), returned: { ordli_saree: 1 } }
    )

    expect(note?.lines[0]).toMatchObject({ cgst_paise: 0, sgst_paise: 0, igst_paise: 7_138 })
    expect(note?.totals).toMatchObject({ igst_paise: 7_138, total_paise: 149_900 })
  })

  it("refuses to take back more than the invoice has left", () => {
    const issued = invoice()
    const first = creditNoteSnapshot(issued, [], {
      kind: "refund",
      amount_paise: paise(100_000),
      returned: {},
    })!

    // ₹1,598 invoiced, ₹1,000 credited: ₹598 left, ₹600 asked.
    expect(() =>
      creditNoteSnapshot(issued, [first], {
        kind: "refund",
        amount_paise: paise(60_000),
        returned: {},
      })
    ).toThrow("The credit note would take back ₹2 more than its invoice has left")
  })

  // The store's own case (ADR 0144): each share split afresh would leave the line a paisa of
  // taxable value its notes never take back; the share that closes the line takes what is left.
  it("adds a line credited over three notes back to the invoice line's taxable value and tax", () => {
    const issued = invoice({
      total: 8231.64,
      items: [item({ unit_price: 8231.64, total: 8231.64, tax_lines: taxes(18) })],
      shipping: null,
    })
    const notes = [43_992, 67_634, 711_538].reduce<
      NonNullable<ReturnType<typeof creditNoteSnapshot>>[]
    >(
      (earlier, amount) => [
        ...earlier,
        creditNoteSnapshot(issued, earlier, {
          kind: "refund",
          amount_paise: paise(amount),
          returned: {},
        })!,
      ],
      []
    )

    const [line] = issued.lines
    const credited = (key: "line_total_paise" | "taxable_paise" | "cgst_paise" | "sgst_paise") =>
      notes.flatMap((note) => note.lines).reduce((sum, one) => sum + one[key], 0)
    expect([
      credited("line_total_paise"),
      credited("taxable_paise"),
      credited("cgst_paise"),
      credited("sgst_paise"),
    ]).toEqual([line!.line_total_paise, line!.taxable_paise, line!.cgst_paise, line!.sgst_paise])
  })
})
