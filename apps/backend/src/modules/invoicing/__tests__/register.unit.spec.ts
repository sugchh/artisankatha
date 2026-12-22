import { gstRateBp, toPaise, type Paise, type RateBp } from "@artisankatha/shared"

import {
  REGISTER_COLUMNS,
  registerCsv,
  registerOptions,
  registerRows,
  type RegisterDocument,
} from "../register"
import type { TaxedLine } from "../snapshot"

// The GST register (04 D.1, D.2; 03 §3.2.4, §3.7): one CSV row per line of
// every invoice and credit note issued in the period, shipping included,
// with its number, date, kind, status, order, the invoice a credit note
// corrects and why, the place of supply, HSN, rate and the amounts in
// rupees; a skipped number is one row of its own. The CA's filing tool
// derives the HSN summary, the documents-issued counts and the B2CL grouping
// from these rows. The seam is the pure function; the booted suite runs the
// script against issued documents and sums the file back to their totals.

const line = (overrides: Partial<TaxedLine> = {}): TaxedLine => ({
  description: "Ivory Garden Kantha Saree",
  hsn: "5208",
  quantity: 1,
  line_total_paise: 131_163 as Paise,
  taxable_paise: 124_917 as Paise,
  rate_bp: 500 as RateBp,
  cgst_paise: 3_123 as Paise,
  sgst_paise: 3_123 as Paise,
  igst_paise: 0 as Paise,
  ...overrides,
})

const shipping = line({
  description: "Delivery",
  line_total_paise: 9_900 as Paise,
  taxable_paise: 9_429 as Paise,
  cgst_paise: 235 as Paise,
  sgst_paise: 236 as Paise,
})

const invoice: RegisterDocument = {
  id: "tax_1",
  kind: "invoice",
  status: "issued",
  number: "AK/26-27/000001",
  // 00:10 IST on 7 October.
  issued_at: new Date("2026-10-06T18:40:00.000Z"),
  order_display_id: 1042,
  invoice_id: null,
  reason: null,
  place_of_supply_code: "19",
  supply_type: "intra_state",
  lines: [line()],
  shipping,
}

describe("registerRows", () => {
  it("writes a row per line of a document, shipping included, with its date in IST and its amounts in rupees", () => {
    const rows = registerRows([invoice], new Map())

    expect(rows).toEqual([
      {
        number: "AK/26-27/000001",
        date: "2026-10-07",
        kind: "invoice",
        status: "issued",
        order: "AK-1042",
        invoice: "",
        reason: "",
        place_of_supply: "19",
        supply_type: "intra_state",
        description: "Ivory Garden Kantha Saree",
        hsn: "5208",
        quantity: "1",
        rate: "5",
        taxable_value: "1249.17",
        cgst: "31.23",
        sgst: "31.23",
        igst: "0.00",
        total: "1311.63",
      },
      expect.objectContaining({
        number: "AK/26-27/000001",
        description: "Delivery",
        taxable_value: "94.29",
        cgst: "2.35",
        sgst: "2.36",
        total: "99.00",
      }),
    ])
  })

  it("names the invoice a credit note corrects and why, and lists a cancelled invoice with its status", () => {
    const note: RegisterDocument = {
      ...invoice,
      id: "tax_2",
      kind: "credit_note",
      number: "AKCN/26-27/00001",
      invoice_id: "tax_1",
      reason: "rto",
      lines: [line({ quantity: 0, rate_bp: 1800 as RateBp })],
      shipping: null,
    }

    const rows = registerRows(
      [{ ...invoice, status: "cancelled" }, note],
      new Map([["tax_1", "AK/26-27/000001"]])
    )

    expect(rows.map((row) => [row.number, row.kind, row.status, row.invoice, row.reason])).toEqual([
      ["AK/26-27/000001", "invoice", "cancelled", "", ""],
      ["AK/26-27/000001", "invoice", "cancelled", "", ""],
      ["AKCN/26-27/00001", "credit_note", "issued", "AK/26-27/000001", "rto"],
    ])
    expect(rows[2]).toMatchObject({ quantity: "0", rate: "18" })
  })

  it("writes an imitation-jewellery set's rate as 3, its CGST and SGST at 1.5% each, and delivery's with it", () => {
    // The snapshot takes the ₹1,299 set's rate from its flat_3 class at issue:
    // ₹1,261.17 taxable and ₹37.83 tax. Delivery, ₹99, follows the one piece
    // it carries, its rate and its HSN.
    const rate = gstRateBp("flat_3", toPaise(1299), new Date(invoice.issued_at))
    const jewellery: RegisterDocument = {
      ...invoice,
      lines: [
        line({
          description: "Black Bead Round Pendant Jewellery Set",
          hsn: "7117",
          line_total_paise: 129_900 as Paise,
          taxable_paise: 126_117 as Paise,
          rate_bp: rate,
          cgst_paise: 1_891 as Paise,
          sgst_paise: 1_892 as Paise,
        }),
      ],
      shipping: {
        ...shipping,
        hsn: "7117",
        taxable_paise: 9_612 as Paise,
        rate_bp: rate,
        cgst_paise: 144 as Paise,
        sgst_paise: 144 as Paise,
      },
    }

    expect(registerRows([jewellery], new Map())).toEqual([
      expect.objectContaining({
        hsn: "7117",
        rate: "3",
        taxable_value: "1261.17",
        cgst: "18.91",
        sgst: "18.92",
        igst: "0.00",
        total: "1299.00",
      }),
      expect.objectContaining({
        description: "Delivery",
        hsn: "7117",
        rate: "3",
        taxable_value: "96.12",
        cgst: "1.44",
        sgst: "1.44",
        total: "99.00",
      }),
    ])
  })

  it("lists a skipped number as one row of its own, with nothing but its number, date, kind and status", () => {
    const skipped: RegisterDocument = {
      ...invoice,
      id: "tax_skipped",
      number: "AK/26-27/000100",
      status: "skipped",
      order_display_id: null,
      place_of_supply_code: null,
      supply_type: null,
      lines: null,
      shipping: null,
    }

    expect(registerRows([skipped], new Map())).toEqual([
      {
        number: "AK/26-27/000100",
        date: "2026-10-07",
        kind: "invoice",
        status: "skipped",
        order: "",
        invoice: "",
        reason: "",
        place_of_supply: "",
        supply_type: "",
        description: "",
        hsn: "",
        quantity: "",
        rate: "",
        taxable_value: "",
        cgst: "",
        sgst: "",
        igst: "",
        total: "",
      },
    ])
  })
})

describe("registerCsv", () => {
  it("writes the header and the rows, quoting a value with a comma, a quote or a line break", () => {
    const [row] = registerRows(
      [{ ...invoice, lines: [line({ description: 'Sabai basket, "large"' })], shipping: null }],
      new Map()
    )

    const csv = registerCsv([row!])

    expect(csv.split("\r\n")).toEqual([
      REGISTER_COLUMNS.join(","),
      'AK/26-27/000001,2026-10-07,invoice,issued,AK-1042,,,19,intra_state,"Sabai basket, ""large""",5208,1,5,1249.17,31.23,31.23,0.00,1311.63',
      "",
    ])
  })

  // The store's own case (ADR 0144): a title an Admin user typed reaches the CA's spreadsheet, so
  // a text cell that begins as a formula would is written as text.
  it("writes a text cell that begins as a formula would with a leading ', and leaves the numbers as they are", () => {
    const formulas = ['=HYPERLINK("https://x.example")', "+91 basket", "-tote", "@SUM(A1)", "\ttab"]
    const rows = registerRows(
      [
        {
          ...invoice,
          lines: formulas.map((description) => line({ description, hsn: "=1+1" })),
          shipping: null,
        },
      ],
      new Map()
    )

    const cells = registerCsv(rows)
      .split("\r\n")
      .slice(1, -1)
      .map((row) => row.split(","))
    expect(cells.map((row) => row[9])).toEqual([
      '"\'=HYPERLINK(""https://x.example"")"',
      "'+91 basket",
      "'-tote",
      "'@SUM(A1)",
      "'\ttab",
    ])
    expect(cells.map((row) => row[10])).toEqual(Array(formulas.length).fill("'=1+1"))
    expect(cells[0]!.slice(11)).toEqual(["1", "5", "1249.17", "31.23", "31.23", "0.00", "1311.63"])
  })
})

describe("registerOptions", () => {
  // 00:30 IST on 1 November: still 31 October in UTC.
  const now = new Date("2026-10-31T19:00:00.000Z")

  it("takes the previous calendar month in IST and a file named after it when given nothing", () => {
    expect(registerOptions([], now)).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
      out: "gst-register-2026-10-01-to-2026-10-31.csv",
      start: new Date("2026-09-30T18:30:00.000Z"),
      end: new Date("2026-10-31T18:30:00.000Z"),
    })
  })

  it("takes the dates and the file given, the period running from 00:00 IST on the first day to 00:00 IST after the last", () => {
    expect(
      registerOptions(["--from", "2027-03-01", "--to", "2027-03-31", "--out", "march.csv"], now)
    ).toEqual({
      from: "2027-03-01",
      to: "2027-03-31",
      out: "march.csv",
      start: new Date("2027-02-28T18:30:00.000Z"),
      end: new Date("2027-03-31T18:30:00.000Z"),
    })
  })

  it("refuses a date the calendar does not have, a period that ends before it starts, and an unknown flag", () => {
    const usage = /npx medusa exec \.\/src\/scripts\/gst-register\.ts --/
    expect(() => registerOptions(["--from", "2026-02-30", "--to", "2026-03-31"], now)).toThrow(
      usage
    )
    expect(() => registerOptions(["--from", "2026-10-31", "--to", "2026-10-01"], now)).toThrow(
      usage
    )
    expect(() => registerOptions(["--month", "10"], now)).toThrow(usage)
    expect(() => registerOptions(["--from"], now)).toThrow(usage)
  })
})
