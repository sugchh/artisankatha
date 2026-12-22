import {
  addCalendarDays,
  fromISTParts,
  istDate,
  istMonth,
  orderNumber,
  percentFromRateBp,
  type IsoDate,
} from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import type { TaxDocumentRow } from "./document"
import type { TaxedLine } from "./snapshot"

// The GST register (ADR 0144): the monthly CSV the operator sends the CA, one row per line of every
// invoice and credit note, delivery included, read from their snapshots and nothing else, so the
// file's totals are the documents' own. Each row carries its document's number, IST date, kind and
// status (a cancelled invoice keeps its number and is counted), the order, for a credit note the
// invoice it corrects and why, the place of supply as the GST state code, the supply type, then the
// line's description, HSN, quantity, rate in percent and amounts in rupees with two decimals. A
// `skipped` number is one row with nothing but its number, date, kind and status. The CA's filing
// tool derives GSTR-1's HSN summary (Table 12), the documents-issued counts with their cancelled
// and skipped numbers (Table 13) and the B2CL grouping from these rows.

export const REGISTER_COLUMNS = [
  "number",
  "date",
  "kind",
  "status",
  "order",
  "invoice",
  "reason",
  "place_of_supply",
  "supply_type",
  "description",
  "hsn",
  "quantity",
  "rate",
  "taxable_value",
  "cgst",
  "sgst",
  "igst",
  "total",
] as const

export type RegisterRow = Readonly<Record<(typeof REGISTER_COLUMNS)[number], string>>

/** The columns of a tax document the register reads, as the service answers them. */
export type RegisterDocument = Pick<
  TaxDocumentRow,
  | "id"
  | "kind"
  | "status"
  | "number"
  | "order_display_id"
  | "invoice_id"
  | "reason"
  | "place_of_supply_code"
  | "supply_type"
  | "lines"
  | "shipping"
> &
  Readonly<{ issued_at: Date | string }>

const rupees = (paise: number) => (paise / 100).toFixed(2)
const percent = (line: TaxedLine) => String(Number(percentFromRateBp(line.rate_bp).toFixed(2)))

/** The register's rows, in the documents' order; `invoiceNumbers` names the invoice each credit note corrects. */
export function registerRows(
  documents: readonly RegisterDocument[],
  invoiceNumbers: ReadonlyMap<string, string>
): RegisterRow[] {
  return documents.flatMap((document) => {
    const head = {
      number: document.number,
      date: istDate(new Date(document.issued_at)),
      kind: document.kind,
      status: document.status,
    }
    if (document.status === "skipped") return [{ ...head, ...blank() }]
    const lines: readonly TaxedLine[] = [
      ...(document.lines ?? []),
      ...(document.shipping ? [document.shipping] : []),
    ]
    return lines.map((line): RegisterRow => ({
      ...head,
      order: document.order_display_id === null ? "" : orderNumber(document.order_display_id),
      invoice: document.invoice_id ? (invoiceNumbers.get(document.invoice_id) ?? "") : "",
      reason: document.reason ?? "",
      place_of_supply: document.place_of_supply_code ?? "",
      supply_type: document.supply_type ?? "",
      description: line.description,
      hsn: line.hsn,
      quantity: String(line.quantity),
      rate: percent(line),
      taxable_value: rupees(line.taxable_paise),
      cgst: rupees(line.cgst_paise),
      sgst: rupees(line.sgst_paise),
      igst: rupees(line.igst_paise),
      total: rupees(line.line_total_paise),
    }))
  })
}

/** The columns that hold numbers: written as they are, a minus sign included. */
const NUMBER_COLUMNS: ReadonlySet<string> = new Set([
  "quantity",
  "rate",
  "taxable_value",
  "cgst",
  "sgst",
  "igst",
  "total",
])

/**
 * The rows as CSV (RFC 4180): the header, then a row a line, each ending in CRLF. A text cell that
 * begins as a spreadsheet formula would, such as a product titled "=HYPERLINK(…)", is written with a
 * leading ', so the CA's spreadsheet shows it as text and never runs it.
 */
export function registerCsv(rows: readonly RegisterRow[]): string {
  const lines = [
    REGISTER_COLUMNS.join(","),
    ...rows.map((row) =>
      REGISTER_COLUMNS.map((column) =>
        field(NUMBER_COLUMNS.has(column) ? row[column] : asText(row[column]))
      ).join(",")
    ),
  ]
  return lines.map((line) => `${line}\r\n`).join("")
}

const FORMULA_START = /^[=+\-@\t\r]/

const asText = (value: string) => (FORMULA_START.test(value) ? `'${value}` : value)

function field(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

function blank(): Omit<RegisterRow, "number" | "date" | "kind" | "status"> {
  return {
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
  }
}

/** The register's period and file: the IST dates, the instants they run between, and where it is written. */
export type RegisterOptions = Readonly<{
  from: IsoDate
  to: IsoDate
  out: string
  /** 00:00 IST on `from`. */
  start: Date
  /** 00:00 IST the day after `to`: the period runs up to it. */
  end: Date
}>

const USAGE =
  "gst-register takes a period in IST and a file, each optional: npx medusa exec ./src/scripts/gst-register.ts -- [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--out file.csv]. The period is the previous month in IST unless given"
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const FLAGS = ["--from", "--to", "--out"] as const
type Flag = (typeof FLAGS)[number]

const isFlag = (word: string | undefined): word is Flag => FLAGS.some((flag) => flag === word)

/**
 * The script's arguments read: `--from` and `--to` are IST dates, both days included, by default
 * the calendar month before the one `now` falls in, which is what the operator sends the CA early
 * each month; `--out` is the file, by default named after the period.
 */
export function registerOptions(args: readonly string[], now: Date): RegisterOptions {
  const given: Partial<Record<Flag, string>> = {}
  for (let index = 0; index < args.length; index += 2) {
    const [flag, value] = [args[index], args[index + 1]]
    if (!isFlag(flag) || value === undefined) refuse()
    given[flag] = value
  }
  const lastMonthEnd = addCalendarDays(`${istMonth(now)}-01`, -1)
  const from = given["--from"] ?? `${lastMonthEnd.slice(0, 7)}-01`
  const to = given["--to"] ?? lastMonthEnd
  const start = midnight(from)
  if (!start || !midnight(to) || from > to) refuse()
  const end = midnight(addCalendarDays(to, 1))
  if (!end) refuse()
  return { from, to, out: given["--out"] ?? `gst-register-${from}-to-${to}.csv`, start, end }
}

/** 00:00 IST on a date, or none for text that is not a date the calendar has. */
function midnight(date: string): Date | null {
  if (!ISO_DATE.test(date)) return null
  const [year = 0, month = 0, day = 0] = date.split("-").map(Number)
  return fromISTParts({ year, month, day, hour: 0, minute: 0, second: 0 })
}

function refuse(): never {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, USAGE)
}
