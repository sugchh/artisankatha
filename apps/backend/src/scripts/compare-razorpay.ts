import { formatISTClock, fromISTParts, istDate } from "@artisankatha/shared"
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { scriptArguments } from "../config/env"
import { now } from "../lib/clock"
import {
  differencesOf,
  readRazorpaySince,
  readStoreRows,
  type Difference,
  saidOf,
  type Held,
} from "../lib/compare-razorpay"
import { razorpayAccount } from "../modules/razorpay/account"

// What Razorpay did since a moment that the store doesn't know of (ADR 0190), for the operator once the
// store's database is of an earlier moment than the money: brought back from a dump, or rewound. The
// moment is the one the database is of, in India's time, or as a dump's name writes it, in UTC. It lists
// the payments that no order has, the orders whose money went back, and the refunds that an order
// doesn't show, each with its Razorpay ids (lib/compare-razorpay.ts). It changes nothing, here or at
// Razorpay, and names no shopper. Run it from apps/backend:
//
//   npx medusa exec ./src/scripts/compare-razorpay.ts -- --since "2026-12-23 02:30"

const USAGE =
  "compare-razorpay takes the moment the database is of, in India's time, or as a dump's name has it: npx medusa exec ./src/scripts/compare-razorpay.ts -- --since \"2026-12-23 02:30\""

/** "2026-12-23 02:30", in India's time. */
const IN_INDIA = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/
/** "2026-12-22T210000Z", as a dump's name has it, in UTC. */
const IN_A_NAME = /^(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})Z$/

/** The moment from the script's arguments, or a refusal that says how to run it. */
export function sinceOf(given: readonly string[], at: Date): Date {
  const [flag, value = "", ...rest] = given
  const since = flag === "--since" && rest.length === 0 ? momentOf(value) : null
  if (!since || since >= at) throw new MedusaError(MedusaError.Types.INVALID_DATA, USAGE)
  return since
}

function momentOf(value: string): Date | null {
  const [, day, h, m, s] = IN_A_NAME.exec(value) ?? []
  if (day) {
    const named = new Date(`${day}T${h}:${m}:${s}.000Z`)
    return Number.isNaN(named.getTime()) ? null : named
  }
  const parts = IN_INDIA.exec(value)?.slice(1).map(Number)
  if (!parts) return null
  const [year, month, date, hour, minute] = parts as [number, number, number, number, number]
  return fromISTParts({ year, month, day: date, hour, minute, second: 0 })
}

export default async function compareRazorpay({ container, args }: ExecArgs): Promise<void> {
  const since = sinceOf([...args, ...scriptArguments(process.argv)], now())
  const { payments, differences } = await runCompareRazorpay(container, since)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  for (const line of reportOf(since, payments, differences)) logger.info(line)
}

/**
 * From when Razorpay is read: an hour before the moment. Razorpay dates a payment by its beginning, and
 * one whose shopper was at the bank at the moment made its order after it. What was whole by then agrees,
 * and adds nothing.
 */
const lookFrom = (since: Date) => new Date(since.getTime() - 60 * 60_000)

/** The lines the script prints: from when it looked, each difference, and that it only read. */
export function reportOf(
  since: Date,
  payments: readonly Held[],
  differences: readonly Difference[]
): string[] {
  const looked = lookFrom(since)
  const from = `${istDate(looked)} ${formatISTClock(looked)}`
  return [
    `compare-razorpay: Razorpay's payments and refunds since ${from} in India, an hour before the moment you gave: ${payments.length} payments read`,
    ...saidOf(differences),
    "compare-razorpay: only read, nothing was changed",
  ]
}

/** The comparison behind the arguments, so a test runs it with the container. */
export async function runCompareRazorpay(
  container: MedusaContainer,
  since: Date
): Promise<Readonly<{ payments: Held[]; differences: Difference[] }>> {
  const account = razorpayAccount()
  if (!account) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Razorpay is not configured: set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET"
    )
  }
  const payments = await readRazorpaySince(account.api, lookFrom(since), now())
  const orders = payments.flatMap(({ razorpay_order_id: id }) => (id ? [id] : []))
  const store = await readStoreRows(container, [...new Set(orders)])
  return { payments, differences: differencesOf(payments, store) }
}
