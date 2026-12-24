import path from "node:path"

import {
  COUNTRY_OF_ORIGIN,
  CREDIT_NOTE_REASON_NAMES,
  PAYMENT_METHOD_NAMES,
  SELLER_DETAIL_TERMS as TERMS,
  TAX_NOTE,
  consumerCareLine,
  formatFullDate,
  formatINRWithPaise,
  formatMonthAndYear,
  grievanceOfficerDetails,
  isSeen,
  istDate,
  orderNumber,
  percentFromRateBp,
  phoneText,
  type Paise,
  type SupplyType,
} from "@artisankatha/shared"
import type { MedusaResponse } from "@medusajs/framework/http"

import {
  documentFileName,
  type PrintableCreditNote,
  type PrintableDocument,
  type PrintableInvoice,
} from "./document"
import type { InvoiceLine, InvoiceSnapshot, PartySnapshot, TaxedLine } from "./snapshot"

// The tax documents' PDFs (ADR 0140, ADR 0144), rendered on each request from their snapshots and
// never stored. The invoice: the tax invoice of CGST Rule 46, carried over to more pages when its
// lines need them, then the parcel's Legal Metrology declaration on a page of its own, which the
// operator prints with the invoice and packs in the parcel. A cancelled invoice keeps its number
// and its lines, says it is cancelled on every page and in its title, and has no declaration, as
// no parcel leaves. The credit note: the same pages for CGST Rule 53, naming the invoice it
// corrects and why, with no declaration. It is JSX for React PDF, whose flexbox lays
// each page out and whose own page breaks carry the lines over, with the table's head repeated on
// each page. One font at one weight, in tabular figures, every amount with its paise, so a column
// lines up on the decimal point, and one ink, black, with labels and notes lighter by opacity: a
// tax document holds none of DESIGN.md's colours. The declaration's words are the piece page's,
// from the shared package.

/**
 * React PDF as the backend loads it. The package is ES modules only and the backend compiles to
 * CommonJS, so it comes in through `import()` at the first render, and only its types come in
 * statically.
 */
type ReactPdf = typeof import("@react-pdf/renderer", { with: { "resolution-mode": "import" } })
type Style = Parameters<ReactPdf["StyleSheet"]["create"]>[0][string]

/**
 * The one font: the storefront's Bricolage Grotesque subset (Latin and ₹) at weight 400, made into
 * TrueType, since a WOFF2 file prints blank while its text still extracts. It is read from the
 * working directory, as the seed folder is: Medusa runs from the backend's folder in development,
 * tests, scripts and the image. `medusa build` copies only compiled code, so the backend's
 * Dockerfile copies `fonts/` into the image's working directory (ADR 0146). Its test reads it too.
 */
export const INVOICE_FONT_FILE = path.join(
  process.cwd(),
  "fonts",
  "bricolage-grotesque-400-latin-inr.ttf"
)
const FONT_FAMILY = "Bricolage Grotesque"

/**
 * The longest word kept whole, so a name or a number reads whole. A longer one, such as an address
 * line typed without spaces, may break every 12 characters, so it stays inside its column.
 */
const LONGEST_WHOLE_WORD = 18
const WORD_PARTS = /.{1,12}/gu

export async function renderInvoicePdf(invoice: PrintableInvoice): Promise<Buffer> {
  const { renderToBuffer, InvoicePdf } = await reactPdf()
  return renderToBuffer(<InvoicePdf invoice={invoice} />)
}

export async function renderCreditNotePdf(note: PrintableCreditNote): Promise<Buffer> {
  const { renderToBuffer, CreditNotePdf } = await reactPdf()
  return renderToBuffer(<CreditNotePdf note={note} />)
}

/**
 * Answers a request with a tax document's PDF, rendered now: shown in the browser (`inline`) or
 * saved as a file (`attachment`), named after its number, and kept in no cache.
 */
export async function sendDocumentPdf(
  res: MedusaResponse,
  document: PrintableDocument,
  disposition: "inline" | "attachment"
): Promise<void> {
  const { number } = document.kind === "invoice" ? document.invoice : document.note
  const pdf =
    document.kind === "invoice"
      ? await renderInvoicePdf(document.invoice)
      : await renderCreditNotePdf(document.note)
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `${disposition}; filename="${documentFileName(number)}"`)
  res.setHeader("Cache-Control", "private, no-store")
  res.send(pdf)
}

let loading: ReturnType<typeof load> | undefined

/** React PDF and the documents drawn with it, loaded once. */
function reactPdf() {
  loading ??= load()
  return loading
}

async function load() {
  const pdf = await import("@react-pdf/renderer")
  pdf.Font.register({ family: FONT_FAMILY, src: INVOICE_FONT_FILE })
  pdf.Font.registerHyphenationCallback((word) =>
    word.length > LONGEST_WHOLE_WORD ? (word.match(WORD_PARTS) ?? [word]) : [word]
  )
  return { renderToBuffer: pdf.renderToBuffer, ...taxDocuments(pdf) }
}

// --- the measures --------------------------------------------------------------------------------

/** A4's height in points, as React PDF sizes the page. */
const A4_HEIGHT = 841.89
const MARGIN = 48
const SIZE = { title: 18, trade: 12, heading: 10.5, body: 9, small: 7.5 } as const
const LINE_HEIGHT = 1.3
/** Labels and notes: the one ink, lighter. */
const MUTED = 0.6
const RULE = { borderColor: "#000", width: 0.5 } as const
const CELL_PADDING = 4
const LABEL_WIDTH = 92
/** The space after a block: the details, the parties, a declared piece. */
const BLOCK_GAP = 12
/** The space between related parts: the totals and the table, the buyer and a delivery address. */
const SMALL_GAP = 8
const COLUMN_GAP = 16
const QTY_WIDTH = 34
/** The Total column's width, which the sums under the table fill too. */
const TOTAL_WIDTH = 74
const TOTALS_LABEL_WIDTH = 120
const SIGNATURE_GAP = 16
/** Room to sign above "Authorised signatory". */
const SIGNATURE_SPACE = 24
/** How far into the top and bottom margins a continued page's heading and the page count sit. */
const MARGIN_LINE = 24

/**
 * A size of the font with its line height. They are set together because React PDF turns a line
 * height into points at the size it is set with, and a smaller or larger child inherits the points.
 */
const textOf = (fontSize: number) => ({ fontSize, lineHeight: LINE_HEIGHT })

const rule = { borderTopWidth: RULE.width, borderTopColor: RULE.borderColor }

const styles = {
  page: {
    padding: MARGIN,
    fontFamily: FONT_FAMILY,
    // Tabular figures: the amounts in a column sit under each other.
    fontFeatureSettings: ["tnum"],
    color: "#000",
    ...textOf(SIZE.body),
  },
  runningHead: {
    position: "absolute",
    top: MARGIN_LINE,
    left: MARGIN,
    right: MARGIN,
    ...textOf(SIZE.heading),
  },
  pageCount: {
    position: "absolute",
    // Placed from the top: React PDF 4.9.2 draws nothing for a page count placed from the bottom
    // whose height comes from its line height.
    top: A4_HEIGHT - MARGIN_LINE - SIZE.small * LINE_HEIGHT,
    left: MARGIN,
    right: MARGIN,
    textAlign: "right",
    opacity: MUTED,
    ...textOf(SIZE.small),
  },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  title: textOf(SIZE.title),
  // Lowered by about 6 points, where the title's larger line has its baseline, so they share it.
  trade: { ...textOf(SIZE.trade), marginTop: 6 },
  heading: textOf(SIZE.heading),
  small: textOf(SIZE.small),
  muted: { opacity: MUTED },
  block: { marginTop: BLOCK_GAP },
  row: { flexDirection: "row" },
  label: { width: LABEL_WIDTH, paddingRight: SMALL_GAP, opacity: MUTED },
  value: { flex: 1 },
  parties: { flexDirection: "row", marginTop: BLOCK_GAP, gap: COLUMN_GAP },
  party: { flex: 1 },
  tableHead: {
    flexDirection: "row",
    marginTop: BLOCK_GAP,
    paddingBottom: CELL_PADDING,
    borderBottomWidth: RULE.width,
    borderBottomColor: RULE.borderColor,
  },
  tableRow: { flexDirection: "row", paddingVertical: CELL_PADDING },
  closing: { marginTop: CELL_PADDING },
  totals: { ...rule, paddingTop: SMALL_GAP - CELL_PADDING },
  sum: { flexDirection: "row", justifyContent: "flex-end" },
  // Its label ends where the last tax column's figures end.
  sumLabel: { width: TOTALS_LABEL_WIDTH, paddingRight: CELL_PADDING, textAlign: "right" },
  sumAmount: { width: TOTAL_WIDTH, textAlign: "right" },
  total: {
    ...rule,
    ...textOf(SIZE.heading),
    alignSelf: "flex-end",
    width: TOTALS_LABEL_WIDTH + TOTAL_WIDTH,
    marginTop: CELL_PADDING,
    paddingTop: CELL_PADDING,
  },
  signature: { marginTop: SIGNATURE_GAP },
  signatory: { marginTop: SIGNATURE_SPACE, opacity: MUTED },
  declaredPiece: { marginBottom: BLOCK_GAP },
  contacts: { ...rule, paddingTop: BLOCK_GAP },
} satisfies Record<string, Style>

// --- the tax document's table --------------------------------------------------------------------

/** GST's Unique Quantity Code for pieces, the unit every piece's line counts in. */
const PIECES = "PCS"

/** A line of the table: its taxed line, what the piece includes, and its quantity with its unit. */
type Row = Readonly<{ line: TaxedLine; notes: readonly string[]; quantity: string }>

type Column = Readonly<{
  label: string
  width: number
  align: "left" | "right"
  cell: (row: Row) => string
}>

const percent = (value: number) => `${Number(value.toFixed(2))}%`

const column = (
  label: string,
  width: number,
  cell: (row: Row) => string,
  align: Column["align"] = "right"
): Column => ({ label, width, align, cell })

// The columns either supply type shares, at its widths, around its tax columns. Each set fills
// the A4 page's 499 points between the margins.
const columns = (
  widths: Readonly<{ description: number; hsn: number; taxable: number }>,
  taxes: readonly Column[]
): readonly Column[] => [
  column("Description", widths.description, ({ line }) => line.description, "left"),
  column("HSN", widths.hsn, ({ line }) => line.hsn, "left"),
  column("Qty", QTY_WIDTH, ({ quantity }) => quantity),
  column("Taxable value", widths.taxable, ({ line }) => formatINRWithPaise(line.taxable_paise)),
  ...taxes,
  column("Total", TOTAL_WIDTH, ({ line }) => formatINRWithPaise(line.line_total_paise)),
]

type Totals = InvoiceSnapshot["totals"]

/** What each supply type prints: its columns, and its tax rows under the totals. */
const LAYOUT: Readonly<
  Record<
    SupplyType,
    Readonly<{ columns: readonly Column[]; taxes: (totals: Totals) => [string, Paise][] }>
  >
> = {
  intra_state: {
    columns: columns({ description: 123, hsn: 36, taxable: 60 }, [
      column("CGST %", 34, ({ line }) => percent(percentFromRateBp(line.rate_bp) / 2)),
      column("CGST", 52, ({ line }) => formatINRWithPaise(line.cgst_paise)),
      column("SGST %", 34, ({ line }) => percent(percentFromRateBp(line.rate_bp) / 2)),
      column("SGST", 52, ({ line }) => formatINRWithPaise(line.sgst_paise)),
    ]),
    taxes: (totals) => [
      ["CGST", totals.cgst_paise],
      ["SGST", totals.sgst_paise],
    ],
  },
  inter_state: {
    columns: columns({ description: 177, hsn: 40, taxable: 68 }, [
      column("IGST %", 40, ({ line }) => percent(percentFromRateBp(line.rate_bp))),
      column("IGST", 66, ({ line }) => formatINRWithPaise(line.igst_paise)),
    ]),
    taxes: (totals) => [["IGST", totals.igst_paise]],
  },
}

/**
 * A cell's box: its column's width, with a gutter after every column but the last. The
 * description's words can fill their column and run on into the HSN code beside it, so its gutter
 * is wider; the amounts' columns have no room for more.
 */
const cellStyle = (table: readonly Column[], index: number): Style => {
  const { width, align } = table[index]
  const gutter = index === table.length - 1 ? 0 : index === 0 ? SMALL_GAP : CELL_PADDING
  return { width, paddingRight: gutter, textAlign: align }
}

/** A count of pieces in GST's unit. */
const pieces = (quantity: number) => `${quantity} ${PIECES}`

/** Delivery's row. Delivery is a service, which has no unit of quantity. */
const deliveryRows = (shipping: TaxedLine | null): Row[] =>
  shipping ? [{ line: shipping, notes: [], quantity: "" }] : []

/**
 * A party as the invoice prints it: the name, the address with its state, the state's GST code and
 * the phone.
 */
const partyLines = (party: PartySnapshot): string[] => [
  party.name,
  ...party.address_lines,
  stateCode(party),
  ...(party.phone ? [party.phone] : []),
]

const stateCode = (party: Readonly<{ state_code: string }>) => `State code ${party.state_code}`

/** The last of a tax document's details: where it is supplied, and the reverse charge. */
const supplyDetails = (
  document: Pick<
    InvoiceSnapshot,
    "buyer" | "delivery_address" | "place_of_supply_code" | "reverse_charge"
  >
): [string, string][] => {
  const supplied = document.delivery_address ?? document.buyer
  return [
    ["Place of supply", `${supplied.state_name} (${document.place_of_supply_code})`],
    ["Reverse charge", document.reverse_charge ? "Yes" : "No"],
  ]
}

/** What the declaration states of one piece, as the piece's page states it. */
const declaredFacts = (line: InvoiceLine): [string, string][] => [
  [TERMS.generic_name, line.generic_name],
  [TERMS.net_quantity, line.net_quantity],
  [TERMS.mrp, `${formatINRWithPaise(line.mrp_paise)} ${TAX_NOTE}`],
  [TERMS.country_of_origin, COUNTRY_OF_ORIGIN],
  ...(line.sku ? [[TERMS.sku, line.sku] satisfies [string, string]] : []),
]

/**
 * What a tax document's pages print: its title, its details, the parties, its lines and its totals,
 * and what the signatory's note calls it.
 */
type TaxPage = Pick<InvoiceSnapshot, "seller" | "buyer" | "delivery_address" | "supply_type"> &
  Readonly<{
    title: string
    /** Which copy it is, under its title: the recipient's invoice, as CGST Rule 48 marks it. */
    copy: string | null
    /** What it is, by its number: the PDF's title, and the head of each page it carries over to. */
    heading: string
    /** "This is a computer-generated invoice.", or credit note. */
    noun: "invoice" | "credit note"
    details: readonly [string, string][]
    rows: readonly Row[]
    totals: Totals
  }>

/**
 * The invoice's pages: a cancelled one keeps its number and its lines, and says so first and on
 * every page, so a page printed alone doesn't read as a live invoice.
 */
const invoicePage = (invoice: PrintableInvoice): TaxPage => ({
  ...invoice,
  title: "Tax invoice",
  copy: "Original for recipient",
  heading: `Tax invoice ${invoice.number}${invoice.status === "cancelled" ? ", cancelled" : ""}`,
  noun: "invoice",
  details: [
    ...(invoice.status === "cancelled" ? [["Status", "Cancelled"] satisfies [string, string]] : []),
    ["Invoice number", invoice.number],
    ["Invoice date", formatFullDate(istDate(invoice.issued_at))],
    ["Order", orderNumber(invoice.order_display_id)],
    ["Payment", PAYMENT_METHOD_NAMES[invoice.payment_method]],
    ...supplyDetails(invoice),
  ],
  rows: [
    ...invoice.lines.map((line) => ({
      line,
      notes: line.included,
      quantity: pieces(line.quantity),
    })),
    ...deliveryRows(invoice.shipping),
  ],
})

/**
 * The credit note's pages, on its invoice's parties: the invoice it corrects and why. A line counts
 * the pieces that came back, and a refund with none back counts none.
 */
const creditNotePage = (note: PrintableCreditNote): TaxPage => ({
  ...note,
  title: "Credit note",
  copy: null,
  heading: `Credit note ${note.number}`,
  noun: "credit note",
  details: [
    ["Credit note number", note.number],
    ["Credit note date", formatFullDate(istDate(note.issued_at))],
    [
      "Original invoice",
      `${note.invoice.number} of ${formatFullDate(istDate(note.invoice.issued_at))}`,
    ],
    ["Order", orderNumber(note.order_display_id)],
    ["Reason", CREDIT_NOTE_REASON_NAMES[note.reason]],
    ["Payment", PAYMENT_METHOD_NAMES[note.payment_method]],
    ...supplyDetails(note),
  ],
  rows: [
    ...note.lines.map((line) => ({
      line,
      notes: [],
      quantity: line.quantity > 0 ? pieces(line.quantity) : "",
    })),
    ...deliveryRows(note.shipping),
  ],
})

// --- the pages -----------------------------------------------------------------------------------

/**
 * The invoice and the credit note drawn with React PDF's primitives, which load with them at the
 * first render.
 */
function taxDocuments({ Document, Page, Text, View }: ReactPdf) {
  /** A label and its value on one line, the label lighter. */
  function Labelled({ label, value }: Readonly<{ label: string; value: string }>) {
    return (
      <View style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{value}</Text>
      </View>
    )
  }

  /**
   * A party's block: its role, lighter, above its lines. An address from before the checkout refused a
   * field with nothing to see in it can hold one, and React PDF can't draw a line of soft hyphens alone.
   */
  function Party({ role, lines }: Readonly<{ role: string; lines: readonly string[] }>) {
    return (
      <View>
        <Text style={[styles.small, styles.muted]}>{role}</Text>
        {lines.filter(isSeen).map((line, index) => (
          <Text key={index}>{line}</Text>
        ))}
      </View>
    )
  }

  /**
   * The heading of a page the content carried over to, in the top margin. It stays empty on a
   * section's first page, which has its own title.
   */
  function RunningHead({ title }: Readonly<{ title: string }>) {
    return (
      <Text
        fixed
        style={styles.runningHead}
        render={({ subPageNumber }) => (subPageNumber > 1 ? `${title}, continued` : null)}
      />
    )
  }

  /**
   * "Page 1 of 2" in the bottom margin, counted within its section: the invoice, the declaration or
   * the credit note. React PDF asks once more before it has split the pages, with no count yet.
   */
  function PageCount() {
    return (
      <Text
        fixed
        style={styles.pageCount}
        render={({ subPageNumber, subPageTotalPages }) =>
          subPageTotalPages ? `Page ${subPageNumber} of ${subPageTotalPages}` : null
        }
      />
    )
  }

  function TaxPages({ page }: Readonly<{ page: TaxPage }>) {
    const layout = LAYOUT[page.supply_type]
    const { seller, totals } = page
    const sums: [string, Paise][] = [
      ["Taxable value", totals.taxable_paise],
      ...layout.taxes(totals),
    ]
    return (
      <Page size="A4" style={styles.page}>
        <RunningHead title={page.heading} />
        <View style={styles.titleRow}>
          <View>
            <Text style={styles.title}>{page.title}</Text>
            {page.copy && <Text style={[styles.small, styles.muted]}>{page.copy}</Text>}
          </View>
          <Text style={styles.trade}>{seller.trade_name}</Text>
        </View>
        <View style={styles.block}>
          {page.details.map(([label, value]) => (
            <Labelled key={label} label={label} value={value} />
          ))}
        </View>
        <View style={styles.parties}>
          <View style={styles.party}>
            <Party
              role="Seller"
              lines={[
                seller.legal_name,
                ...seller.address_lines,
                stateCode(seller),
                `GSTIN ${seller.gstin}`,
              ]}
            />
          </View>
          <View style={styles.party}>
            <Party role="Buyer" lines={partyLines(page.buyer)} />
            {page.delivery_address && (
              <View style={{ marginTop: SMALL_GAP }}>
                <Party role="Delivery address" lines={partyLines(page.delivery_address)} />
              </View>
            )}
          </View>
        </View>
        <View>
          <View fixed style={styles.tableHead}>
            {layout.columns.map((cell, index) => (
              <Text
                key={index}
                style={[cellStyle(layout.columns, index), styles.small, styles.muted]}
              >
                {cell.label}
              </Text>
            ))}
          </View>
          {page.rows.map((row, index) => (
            <View key={index} wrap={false} style={styles.tableRow}>
              {layout.columns.map((cell, at) =>
                at === 0 ? (
                  <View key={at} style={cellStyle(layout.columns, at)}>
                    <Text>{cell.cell(row)}</Text>
                    {row.notes.map((note, noteAt) => (
                      <Text key={noteAt} style={[styles.small, styles.muted]}>
                        {note}
                      </Text>
                    ))}
                  </View>
                ) : (
                  <Text key={at} style={cellStyle(layout.columns, at)}>
                    {cell.cell(row)}
                  </Text>
                )
              )}
            </View>
          ))}
        </View>
        {/* The totals and the signature stay together: on a page of their own when the lines leave
            no room for both. */}
        <View wrap={false} style={styles.closing}>
          <View style={styles.totals}>
            {sums.map(([label, amount]) => (
              <View key={label} style={styles.sum}>
                <Text style={[styles.sumLabel, styles.muted]}>{label}</Text>
                <Text style={styles.sumAmount}>{formatINRWithPaise(amount)}</Text>
              </View>
            ))}
            <View style={[styles.sum, styles.total]}>
              <Text style={styles.sumLabel}>Total</Text>
              <Text style={styles.sumAmount}>{formatINRWithPaise(totals.total_paise)}</Text>
            </View>
          </View>
          <View style={styles.signature}>
            <Text>{`For ${seller.legal_name}`}</Text>
            <Text style={styles.signatory}>Authorised signatory</Text>
            <Text style={[styles.small, styles.muted]}>
              {`This is a computer-generated ${page.noun}.`}
            </Text>
          </View>
        </View>
        <PageCount />
      </Page>
    )
  }

  function DeclarationPages({ invoice }: Readonly<{ invoice: PrintableInvoice }>) {
    const issued = istDate(invoice.issued_at)
    const issuedOn = formatFullDate(issued)
    const { support, grievance_officer: officer } = invoice.seller
    return (
      <Page size="A4" style={styles.page}>
        <RunningHead title={`Declaration for tax invoice ${invoice.number}`} />
        <Text style={styles.title}>Declaration</Text>
        <Text style={[styles.small, styles.muted]}>
          Legal Metrology (Packaged Commodities) Rules, 2011
        </Text>
        <Text style={{ marginTop: SMALL_GAP }}>
          {`For tax invoice ${invoice.number}, order ${orderNumber(invoice.order_display_id)}, ${issuedOn}`}
        </Text>
        {/* The invoice is issued as the parcel is packed: Create shipment issues it before it books
            the courier (ADR 0141). */}
        <Text>{`Month and year of packing: ${formatMonthAndYear(issued)}`}</Text>
        <Text style={{ marginTop: CELL_PADDING, marginBottom: BLOCK_GAP }}>
          {invoice.seller.maker_line}
        </Text>
        {invoice.lines.map((line) => (
          <View key={line.item_id} wrap={false} style={styles.declaredPiece}>
            <Text style={styles.heading}>{line.description}</Text>
            {declaredFacts(line).map(([label, value]) => (
              <Labelled key={label} label={label} value={value} />
            ))}
          </View>
        ))}
        {/* Who answers for the whole parcel, ruled off from the last piece's facts. */}
        <View wrap={false} style={styles.contacts}>
          <Labelled label={TERMS.consumer_care} value={consumerCareLine(support)} />
          <Labelled
            label={TERMS.grievance_officer}
            value={`${officer.name}, ${grievanceOfficerDetails(officer)}, ${phoneText(officer.phone)}`}
          />
        </View>
        <PageCount />
      </Page>
    )
  }

  // A document's issue time is the file's creation time, so it renders the same file each time.
  function InvoicePdf({ invoice }: Readonly<{ invoice: PrintableInvoice }>) {
    const page = invoicePage(invoice)
    return (
      <Document
        title={page.heading}
        author={invoice.seller.legal_name}
        creationDate={invoice.issued_at}
      >
        <TaxPages page={page} />
        {/* A cancelled order's parcel never leaves, so it has nothing to declare. */}
        {invoice.status === "issued" ? <DeclarationPages invoice={invoice} /> : null}
      </Document>
    )
  }

  function CreditNotePdf({ note }: Readonly<{ note: PrintableCreditNote }>) {
    const page = creditNotePage(note)
    return (
      <Document title={page.heading} author={note.seller.legal_name} creationDate={note.issued_at}>
        <TaxPages page={page} />
      </Document>
    )
  }

  return { InvoicePdf, CreditNotePdf }
}
