import { readFileSync } from "node:fs"

import { BUSINESS, type AddressLike, type RateBp } from "@artisankatha/shared"

import { creditNoteSnapshot } from "../credit-note"
import type { PrintableCreditNote, PrintableInvoice } from "../document"
import { INVOICE_FONT_FILE, renderCreditNotePdf, renderInvoicePdf } from "../pdf"
import { invoiceSnapshot, type InvoiceSource, type InvoiceSourceItem } from "../snapshot"

// The tax documents' PDFs, rendered on demand from their snapshots (04 D.2;
// 03 §3.8.5): the text a reader extracts carries the rupee sign through the
// embedded subset font, the tax split, "Reverse charge: No" and the Rule 46
// details, and the invoice's second page is the parcel's Legal Metrology
// declaration; a cancelled invoice says so; a credit note carries the Rule
// 53 details, the invoice it corrects among them, on pages of its own.
//
// The old file whole (ADR 0140), drawn now with React PDF. unpdf ships ES modules only, so it loads
// with import(), as the renderer loads React PDF. The page sweep also reads where each line of text
// sits, since React PDF would draw an overflowing block into the bottom margin where pdfkit
// started an unheaded page. The owner's review gave the pages the store's words: "Order AK-1042"
// without "#", and the place of supply and the reverse charge as labelled facts among the
// invoice's details, so the cases read those. The cancelled invoice and the credit note came with
// ADR 0144, with one case of the store's own: a cancelled invoice says so on every page and in its
// title, and has no declaration, as no parcel leaves.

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

const saree: InvoiceSourceItem = {
  item_id: "ordli_1",
  description: "Ivory Garden Kantha Saree",
  included: ["One saree. Blouse piece not included."],
  sku: "KANTHA-SAR-001",
  hsn: "5208",
  generic_name: "Saree",
  net_quantity: "5.5 m",
  quantity: 1,
  unit_price: 1499,
  total: 1311.625,
  tax_lines: [
    { code: "CGST", rate_bp: 250 as RateBp },
    { code: "SGST", rate_bp: 250 as RateBp },
  ],
}

const source: InvoiceSource = {
  order_id: "order_1",
  display_id: 1042,
  payment_method: "cod",
  total: 1410.625,
  items: [saree],
  shipping: { total: 99, tax_lines: saree.tax_lines },
  billing_address: KOLKATA,
  shipping_address: KOLKATA,
}

/**
 * The time limits of the slow parts: the first render loads React PDF and the font, and the first
 * read loads unpdf, a few hundred milliseconds alone and many seconds on a machine running the
 * whole check at once; the page sweep renders thirty PDFs. Each has its own limit, ten times what
 * it takes on a laptop, so a busy machine fails no case that would pass on a quiet one.
 */
const LOAD_TIMEOUT_MS = 60_000
const SWEEP_TIMEOUT_MS = 60_000

/** The A4 page's width and margins, in points: no text but the page count is drawn outside them. */
const A4_WIDTH = 595.28
const MARGIN = 48
const PAGE_COUNT = /^Page \d+ of \d+$/

const invoice = (overrides: Partial<InvoiceSource> = {}): PrintableInvoice => ({
  number: "AK/26-27/000001",
  status: "issued",
  issued_at: new Date("2026-10-06T06:00:00Z"),
  ...invoiceSnapshot({ ...source, ...overrides }),
})

/** Each page's text as a reader extracts it, wrapped lines joined by a space. */
async function pagesOf(pdf: Buffer): Promise<string[]> {
  const { extractText } = await import("unpdf")
  const { text } = await extractText(new Uint8Array(pdf), { mergePages: false })
  return text.map((page) => page.replace(/\s+/g, " "))
}

/** Each page's runs of text with where they sit, in points from the page's bottom left corner. */
async function textItemsOf(pdf: Buffer) {
  const { extractTextItems } = await import("unpdf")
  const { items } = await extractTextItems(new Uint8Array(pdf))
  return items.map((page) => page.filter((item) => item.str.trim()))
}

// React PDF and unpdf load once, here, not inside the first case's 5 s.
beforeAll(async () => {
  await pagesOf(await renderInvoicePdf(invoice()))
}, LOAD_TIMEOUT_MS)

describe("renderInvoicePdf", () => {
  it("embeds a TrueType font, which pdfkit draws: a WOFF2 file passes every text test and prints blank", () => {
    expect([...readFileSync(INVOICE_FONT_FILE).subarray(0, 4)]).toEqual([0, 1, 0, 0])
  })

  it("renders a PDF whose first page is the tax invoice, with the rupee sign, the CGST and SGST split and the reverse charge", async () => {
    const pdf = await renderInvoicePdf(invoice())

    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")
    const [first] = await pagesOf(pdf)
    expect(first).toContain("Tax invoice")
    expect(first).toContain("AK/26-27/000001")
    expect(first).toContain("6 October 2026")
    expect(first).toContain("Order AK-1042")
    expect(first).toContain("Cash on delivery")
    expect(first).toContain(`GSTIN ${BUSINESS.gstin}`)
    expect(first).toContain(BUSINESS.legal_name)
    expect(first).toContain("Asha Sen")
    expect(first).toContain("State code 19")
    expect(first).toContain("Place of supply West Bengal (19)")
    expect(first).toContain("Reverse charge No")
    expect(first).toContain("Ivory Garden Kantha Saree")
    expect(first).toContain("5208")
    // The line: ₹1,249.17 taxable, 2.5% CGST and SGST of ₹31.23 each.
    expect(first).toMatch(/CGST.*SGST/)
    expect(first).toContain("₹1,249.17")
    expect(first).toContain("2.5%")
    expect(first).toContain("₹31.23")
    // The totals: CGST ₹33.58, SGST ₹33.59, ₹1,410.63 in all.
    expect(first).toContain("₹33.58")
    expect(first).toContain("₹33.59")
    expect(first).toContain("₹1,410.63")
    expect(first).not.toContain("IGST")
  })

  it("says under the signatory that the invoice is computer-generated", async () => {
    const [first] = await pagesOf(await renderInvoicePdf(invoice()))

    expect(first).toContain(
      `For ${BUSINESS.legal_name} Authorised signatory This is a computer-generated invoice.`
    )
  })

  it("puts the parcel's Legal Metrology declaration on the second page", async () => {
    const pages = await pagesOf(await renderInvoicePdf(invoice()))

    expect(pages).toHaveLength(2)
    const declaration = pages[1]!
    expect(declaration).toContain("Declaration")
    expect(declaration).toContain("AK/26-27/000001")
    expect(declaration).toContain(BUSINESS.legal_maker_line)
    expect(declaration).toContain("Ivory Garden Kantha Saree")
    expect(declaration).toContain("Generic name Saree")
    expect(declaration).toContain("Net quantity 5.5 m")
    expect(declaration).toContain("MRP ₹1,499.00 inclusive of all taxes")
    expect(declaration).toContain("Country of origin India")
    expect(declaration).toContain("Piece code KANTHA-SAR-001")
    expect(declaration).toContain(BUSINESS.support.email)
    expect(declaration).toContain(BUSINESS.grievance_officer.name)
    expect(declaration).not.toContain("Tax invoice")
  })

  // The store's own (ADR 0140): an address from before the checkout refused such a field stays on its
  // order, and React PDF can't draw a line of soft hyphens alone.
  it("draws an address that has a line with nothing to see in it, and leaves the line out", async () => {
    const lines = async (address: Partial<AddressLike>) => {
      const buyer = { ...KOLKATA, ...address }
      const document = invoice({ billing_address: buyer, shipping_address: buyer })
      const [first] = await pagesOf(await renderInvoicePdf(document))
      return first!.slice(first!.indexOf("Buyer"))
    }

    expect(await lines({ landmark: "\u00AD" })).toMatch(
      /^Buyer Asha Sen 12 Lake Road Southern Avenue Kolkata, West Bengal 700029/
    )
    expect(await lines({ address_2: "\u00AD\u200B" })).toMatch(
      /^Buyer Asha Sen 12 Lake Road Kolkata, West Bengal 700029/
    )
    expect(await lines({ first_name: "\u00AD", last_name: "\u00AD" })).toMatch(
      /^Buyer 12 Lake Road Southern Avenue/
    )
    expect(await lines({ city: "\u00AD", landmark: "Near \u00ADthe lake" })).toMatch(
      /Southern Avenue Near the lake , West Bengal 700029/
    )
  })

  it("states the month and year of packing on the declaration page, the invoice's issue month in IST", async () => {
    // 20:00 UTC on 30 September is 01:30 IST on 1 October: the invoice is
    // issued at Create shipment, while the parcel is packed.
    const pages = await pagesOf(
      await renderInvoicePdf({ ...invoice(), issued_at: new Date("2026-09-30T20:00:00Z") })
    )

    expect(pages[1]).toContain(
      "For tax invoice AK/26-27/000001, order AK-1042, 1 October 2026 Month and year of packing: October 2026"
    )
  })

  it("states one IGST amount across a state line", async () => {
    const pune: AddressLike = { ...KOLKATA, city: "Pune", province: "in-mh", postal_code: "411004" }
    const igst = [{ code: "IGST", rate_bp: 500 as RateBp }]
    const [first] = await pagesOf(
      await renderInvoicePdf(
        invoice({
          billing_address: pune,
          shipping_address: pune,
          items: [{ ...saree, tax_lines: igst }],
          shipping: { total: 99, tax_lines: igst },
        })
      )
    )

    expect(first).toContain("IGST")
    expect(first).toContain("Place of supply Maharashtra (27)")
    expect(first).toContain("Reverse charge No")
    expect(first).not.toContain("CGST")
    expect(first).not.toContain("SGST")
  })

  it("carries a long order over to more invoice pages, the declaration still on a page of its own after them", async () => {
    const items = Array.from({ length: 40 }, (_, index) => ({
      ...saree,
      description: `Piece ${index + 1}`,
      sku: `KANTHA-SAR-${String(index + 1).padStart(3, "0")}`,
      total: 1499,
    }))
    const pages = await pagesOf(
      await renderInvoicePdf(
        invoice({
          items,
          total: 40 * 1499 + 99,
          shipping: { total: 99, tax_lines: saree.tax_lines },
        })
      )
    )

    const declarationAt = pages.findIndex((page) => page.includes("Declaration"))
    expect(declarationAt).toBeGreaterThan(1)
    expect(pages.slice(0, declarationAt).join(" ")).toContain("Piece 40")
    expect(pages.slice(0, declarationAt).every((page) => page.includes("AK/26-27/000001"))).toBe(
      true
    )
    expect(pages.slice(declarationAt).join(" ")).toContain("Piece code KANTHA-SAR-040")
  })

  // Thirty PDFs rendered and read back, so the totals and the signature reach the foot of the first
  // page, then move to the second with the lines that carry over: about six seconds on a laptop,
  // past Jest's 5 s default.
  it(
    "never lets a page overflow, whatever the number of lines: every invoice page is headed with its number, the total stays with the signature, and every declaration page is headed too",
    async () => {
      for (let count = 1; count <= 30; count += 1) {
        const items = Array.from({ length: count }, (_, index) => ({
          ...saree,
          description: `Piece ${index + 1}`,
          total: 1499,
        }))
        const pdf = await renderInvoicePdf(
          invoice({
            items,
            total: count * 1499 + 99,
            shipping: { total: 99, tax_lines: saree.tax_lines },
          })
        )
        const pages = await pagesOf(pdf)
        const declarationAt = pages.findIndex((page) => page.startsWith("Declaration"))
        const invoicePages = pages.slice(0, declarationAt)
        const context = `${count} lines`
        expect([context, invoicePages.every((page) => page.includes("AK/26-27/000001"))]).toEqual([
          context,
          true,
        ])
        const signed = invoicePages.find((page) => page.includes("Authorised signatory"))
        expect([context, signed?.includes("Total ₹")]).toEqual([context, true])
        const declaration = pages.slice(declarationAt)
        expect([context, declaration.every((page) => page.startsWith("Declaration"))]).toEqual([
          context,
          true,
        ])
        expect([context, declaration.join(" ")]).toEqual([
          context,
          expect.stringContaining(`Piece ${count} Generic name`),
        ])
        const runs = (await textItemsOf(pdf)).flat()
        const inMargin = runs.filter((run) => run.y < MARGIN && !PAGE_COUNT.test(run.str))
        expect([context, inMargin.map((run) => run.str)]).toEqual([context, []])
      }
    },
    SWEEP_TIMEOUT_MS
  )
})

describe("the store's own cases", () => {
  it("counts each piece in GST's unit for pieces, delivery in none, and marks the recipient's copy", async () => {
    const [first] = await pagesOf(await renderInvoicePdf(invoice()))

    expect(first).toContain("Tax invoice Original for recipient")
    expect(first).toMatch(/CGST % CGST SGST % SGST Total/)
    expect(first).toMatch(/Ivory Garden Kantha Saree .*5208 1 PCS ₹1,249\.17/)
    expect(first).toMatch(/Delivery 5208 ₹/)
    expect(first).toMatch(/Total ₹1,410\.63/)
  })

  it("counts the pages of the invoice and of the declaration apart, at the foot of each", async () => {
    const items = Array.from({ length: 30 }, (_, index) => ({
      ...saree,
      item_id: `ordli_${index + 1}`,
      description: `Piece ${index + 1}`,
      total: 1499,
    }))
    const pages = await pagesOf(
      await renderInvoicePdf(
        invoice({
          items,
          total: 30 * 1499 + 99,
          shipping: { total: 99, tax_lines: saree.tax_lines },
        })
      )
    )

    const declarationAt = pages.findIndex((page) => page.startsWith("Declaration"))
    const counts = pages.map((page) => /Page (\d+) of (\d+)$/.exec(page.trim())?.slice(1).join("/"))
    const invoicePages = declarationAt
    const declarationPages = pages.length - declarationAt
    expect(counts).toEqual([
      ...Array.from({ length: invoicePages }, (_, index) => `${index + 1}/${invoicePages}`),
      ...Array.from({ length: declarationPages }, (_, index) => `${index + 1}/${declarationPages}`),
    ])
    expect(declarationPages).toBeGreaterThan(1)
  })

  it("breaks a word too long for its column: a 45-character title stays in the description column, an 80-character address line on the page", async () => {
    const title = `${"Kantha".repeat(7)}Kan`
    const street = "Lakeroad".repeat(10)
    const address: AddressLike = { ...KOLKATA, address_1: street }
    const pdf = await renderInvoicePdf(
      invoice({
        items: [{ ...saree, description: title }],
        billing_address: address,
        shipping_address: address,
      })
    )

    const [first = []] = await textItemsOf(pdf)
    const words = (letters: RegExp) =>
      first.filter((item) => letters.test(item.str)).map((item) => item.str.replace(/-$/, ""))
    // The title's parts end before the HSN column starts, and together they are the whole title.
    const hsn = first.find((item) => item.str === "5208")!
    const titleParts = first.filter((item) => /^[Kanth]+-?$/.test(item.str))
    expect(titleParts.every((item) => item.x + item.width <= hsn.x)).toBe(true)
    expect(words(/^[Kanth]+-?$/).join("")).toBe(title)
    // Every run on the page ends inside the right margin, and the street is whole.
    expect(first.filter((item) => item.x + item.width > A4_WIDTH - MARGIN + 0.01)).toEqual([])
    expect(words(/^[Lakerod]+-?$/).join("")).toBe(street)
  })
})

describe("the cancelled invoice", () => {
  it("says on its first page that it is cancelled, under its own number", async () => {
    const [first] = await pagesOf(await renderInvoicePdf({ ...invoice(), status: "cancelled" }))

    expect(first).toContain("Tax invoice")
    expect(first).toContain("AK/26-27/000001")
    expect(first).toContain("Status Cancelled")
  })

  it("says it is cancelled on every page it carries over to and in its title, and has no declaration, as no parcel leaves", async () => {
    const items = Array.from({ length: 30 }, (_, index) => ({
      ...saree,
      item_id: `ordli_${index + 1}`,
      description: `Piece ${index + 1}`,
      total: 1499,
    }))
    const issued = invoice({ items, total: 30 * 1499 + 99 })
    const pdf = await renderInvoicePdf({ ...issued, status: "cancelled" })

    const pages = await pagesOf(pdf)
    expect(pages.length).toBeGreaterThan(1)
    expect(
      pages
        .slice(1)
        .every((page) => page.startsWith("Tax invoice AK/26-27/000001, cancelled, continued"))
    ).toBe(true)
    expect(pages.join(" ")).not.toContain("Declaration")
    const { getMeta } = await import("unpdf")
    const titleOf = async (rendered: Buffer) => (await getMeta(new Uint8Array(rendered))).info.Title
    expect(await titleOf(pdf)).toBe("Tax invoice AK/26-27/000001, cancelled")
    expect(await titleOf(await renderInvoicePdf(issued))).toBe("Tax invoice AK/26-27/000001")
  })
})

describe("renderCreditNotePdf", () => {
  const issued = invoice()
  const note = (): PrintableCreditNote => ({
    ...issued,
    ...creditNoteSnapshot(issued, [], { kind: "unpaid_return", returned: { ordli_1: 1 } })!,
    number: "AKCN/26-27/00001",
    issued_at: new Date("2026-10-20T06:00:00Z"),
    reason: "rto",
    invoice: { number: issued.number, issued_at: issued.issued_at },
  })

  it("renders the credit note on its own pages, with the invoice it corrects, why, the tax split and the reverse charge", async () => {
    const pages = await pagesOf(await renderCreditNotePdf(note()))

    expect(pages).toHaveLength(1)
    const [first] = pages
    expect(first).toContain("Credit note")
    expect(first).toContain("Credit note number AKCN/26-27/00001")
    expect(first).toContain("Credit note date 20 October 2026")
    expect(first).toContain("Original invoice AK/26-27/000001 of 6 October 2026")
    expect(first).toContain("Reason Return to origin")
    expect(first).toContain("Order AK-1042")
    expect(first).toContain(`GSTIN ${BUSINESS.gstin}`)
    expect(first).toContain("Place of supply West Bengal (19)")
    expect(first).toContain("Reverse charge No")
    expect(first).toContain("Ivory Garden Kantha Saree")
    expect(first).toContain("Delivery")
    expect(first).toMatch(/CGST.*SGST/)
    // The whole invoice taken back: ₹1,410.63.
    expect(first).toContain("₹1,410.63")
    expect(first).toContain("Authorised signatory")
    expect(first).not.toContain("Tax invoice")
    expect(first).not.toContain("Declaration")
  })

  it("says under the signatory that the credit note is computer-generated", async () => {
    const [first] = await pagesOf(await renderCreditNotePdf(note()))

    expect(first).toContain(
      `For ${BUSINESS.legal_name} Authorised signatory This is a computer-generated credit note.`
    )
  })
})
