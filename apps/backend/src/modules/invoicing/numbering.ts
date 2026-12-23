import { financialYear } from "@artisankatha/shared"
import type { ILockingModule } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { now } from "../../lib/clock"
import type InvoicingModuleService from "./service"

// The numbers of tax documents (ADR 0140; CGST Rules 46 and 53): a series for each kind, numbered
// for each financial year in IST, each number at most 16 characters, and the lock each series and
// year takes its next number under. Invoices are numbered in AK, and their credit notes in AKCN,
// both through withNextNumber (ADR 0144).

/** What a tax document is: an invoice, or a credit note that corrects one. */
export const TAX_DOCUMENT_KINDS = ["invoice", "credit_note"] as const
export type TaxDocumentKind = (typeof TAX_DOCUMENT_KINDS)[number]

/** The series each kind is numbered in. */
export const TAX_DOCUMENT_SERIES = {
  invoice: "AK",
  credit_note: "AKCN",
} as const satisfies Readonly<Record<TaxDocumentKind, string>>

export type TaxDocumentSeries = (typeof TAX_DOCUMENT_SERIES)[TaxDocumentKind]

/** The longest number CGST Rules 46 and 53 allow. */
export const DOCUMENT_NUMBER_MAX_LENGTH = 16

// The sequence's width in each series: "AK/26-27/000123" is 15 characters and "AKCN/26-27/00007"
// is 16, so the last number of each series still fits.
const SEQ_DIGITS: Readonly<Record<TaxDocumentSeries, number>> = { AK: 6, AKCN: 5 }

const FINANCIAL_YEAR = /^\d{2}-\d{2}$/

/** "AK/26-27/000123": the series, the financial year and the sequence, padded with zeros. */
export function documentNumber(
  series: TaxDocumentSeries,
  financialYear: string,
  seq: number
): string {
  if (!FINANCIAL_YEAR.test(financialYear)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_ARGUMENT,
      `Not a financial year as the series write it: ${financialYear}`
    )
  }
  const digits = SEQ_DIGITS[series]
  if (!Number.isInteger(seq) || seq < 1) {
    throw new MedusaError(
      MedusaError.Types.INVALID_ARGUMENT,
      `A tax document's sequence is a whole number from 1: ${String(seq)}`
    )
  }
  const last = 10 ** digits - 1
  if (seq > last) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `${series} has no number past ${last} in ${financialYear}`
    )
  }
  return `${series}/${financialYear}/${String(seq).padStart(digits, "0")}`
}

/** The lock that one series and financial year is numbered under. */
export function documentLockKey(series: TaxDocumentSeries, financialYear: string): string {
  return `invoice:${series}:${financialYear}`
}

/**
 * The lock that whatever changes one order's tax documents runs under, its corrections and an invoice
 * issued in place of another alike: how long one waits for it, and how long a dead run's lasts.
 */
export function orderTaxLock(orderId: string) {
  return { key: `tax:${orderId}`, timeout: 60, expire: 60 } as const
}

/** How long an issue waits for its series' lock, in seconds. */
const SERIES_LOCK_TIMEOUT_S = 30

/** The number an issue takes, if it writes a document. */
export type NextNumber = Readonly<{
  financial_year: string
  seq: number
  number: string
  issued_at: Date
}>

/**
 * Runs an issue under its series' lock with the next number of the series and year, and answers
 * what the issue answers. The lock is taken here with the locking module's execute, so it holds
 * when the issue's step runs inside another workflow, where Medusa's acquireLockStep skips itself.
 * Inside the lock the issue time is read and the year checked again (a wait that crosses midnight
 * on 31 March numbers in the new year), then the number is one past the highest sequence any
 * document of the series and year holds, deleted and `skipped` rows too. The unique index on
 * (series, financial_year, seq) is the backstop. The issue's own work runs inside the lock, so it
 * sees every document issued before it, and numbers and dates rise together.
 */
export async function withNextNumber<Result>(
  {
    invoicing,
    locking,
    series,
  }: Readonly<{
    invoicing: InvoicingModuleService
    locking: ILockingModule
    series: TaxDocumentSeries
  }>,
  issue: (next: NextNumber) => Promise<Result>
): Promise<Result> {
  for (;;) {
    const year = financialYear(now())
    const done = await locking.execute(
      documentLockKey(series, year),
      async () => {
        const issuedAt = now()
        if (financialYear(issuedAt) !== year) return null
        const [last] = await invoicing.listTaxDocuments(
          { series, financial_year: year },
          { order: { seq: "DESC" }, take: 1, withDeleted: true }
        )
        const seq = (last?.seq ?? 0) + 1
        return {
          result: await issue({
            financial_year: year,
            seq,
            number: documentNumber(series, year, seq),
            issued_at: issuedAt,
          }),
        }
      },
      { timeout: SERIES_LOCK_TIMEOUT_S }
    )
    if (done) return done.result
  }
}
