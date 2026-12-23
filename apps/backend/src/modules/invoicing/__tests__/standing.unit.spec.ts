import type { Paise, PaymentProvider } from "@artisankatha/shared"

import type { OrderInvoice, TaxDocumentRow } from "../document"
import { invoiceStanding, type InvoicedOrder } from "../standing"

// Whether an order's invoice still says what the order comes to, once the operator has edited the
// order in Admin (ADR 0171).

const paise = (value: number) => value as Paise
const NOW = new Date("2026-10-06T06:00:00.000Z")

/** An invoice of two pieces at ₹1,499, issued the same day unless a case says otherwise. */
const invoice = (changes: object = {}) =>
  ({
    id: "tax_1",
    number: "AK/26-27/000123",
    kind: "invoice",
    status: "issued",
    issued_at: NOW,
    order_id: "order_1",
    order_display_id: 1001,
    payment_method: "cod",
    ...{ seller: {}, buyer: {}, place_of_supply_code: "19", supply_type: "intra_state" },
    reverse_charge: false,
    lines: [{ item_id: "ordli_1", quantity: 2, line_total_paise: 299_800 }],
    shipping: null,
    totals: { total_paise: 299_800 },
    ...changes,
  }) as unknown as OrderInvoice
const note = (total_paise: number) => ({ totals: { total_paise } }) as unknown as TaxDocumentRow

const order = (
  order_paise: number,
  quantity: number,
  payment_method: PaymentProvider = "cod"
): InvoicedOrder => ({
  display_id: 1001,
  payment_method,
  order_paise: paise(order_paise),
  lines: [{ id: "ordli_1", quantity }],
})

describe("invoiceStanding", () => {
  const standing = (
    now: InvoicedOrder,
    { row = invoice(), notes = [] }: { row?: OrderInvoice | null; notes?: TaxDocumentRow[] } = {}
  ) => invoiceStanding(row, notes, now, NOW)

  it("stands while it says the order's amount, its pieces and its way to pay, a paisa of rounding aside", () => {
    expect(standing(order(299_800, 2))).toEqual({ kind: "stands" })
    expect(standing(order(299_801, 2))).toEqual({ kind: "stands" })
  })

  it("is outgrown once an edit changed the amount either way, the pieces at one amount, or the way to pay", () => {
    const outgrown = { kind: "outgrown", invoice_id: "tax_1" }
    expect(standing(order(149_900, 1))).toEqual(outgrown)
    expect(standing(order(449_700, 3))).toEqual(outgrown)
    expect(standing(order(299_800, 1))).toEqual(outgrown)
    expect(standing(order(299_800, 2, "razorpay"))).toEqual(outgrown)
    const other = { id: "ordli_2", quantity: 2 }
    expect(standing({ ...order(299_800, 2), lines: [other] })).toEqual(outgrown)
  })

  it("stands when a credit note says what went back since, though the pieces are fewer", () => {
    expect(standing(order(149_900, 1), { notes: [note(100_000), note(49_900)] })).toEqual({
      kind: "stands",
    })
  })

  it("has nothing to replace in an order with no invoice, or whose invoice was cancelled as its new one stopped", () => {
    expect(standing(order(149_900, 1), { row: null })).toEqual({ kind: "stands" })
    const row = invoice({ status: "cancelled" })
    expect(standing(order(149_900, 1), { row })).toEqual({ kind: "stands" })
  })

  it("refuses to replace one that a credit note answers, or one of an earlier month in India", () => {
    const why = (reason: string) =>
      `Order #1001 comes to ₹1,499, and its invoice AK/26-27/000123 says ${reason}. Cancel the order, and have the shopper order again.`
    expect(standing(order(149_900, 1), { notes: [note(10_000)] })).toEqual({
      kind: "refused",
      why: why("₹2,898. The invoice can't be replaced, since a credit note already answers it"),
    })
    // 23:59 on 30 September in India.
    const row = invoice({ issued_at: new Date("2026-09-30T18:29:00.000Z") })
    expect(standing(order(149_900, 1), { row })).toEqual({
      kind: "refused",
      why: why("₹2,998. The invoice can't be replaced, since it was issued in an earlier month"),
    })
    const first = invoice({ issued_at: new Date("2026-09-30T18:30:00.000Z") })
    expect(standing(order(149_900, 1), { row: first })).toMatchObject({ kind: "outgrown" })
  })
})
