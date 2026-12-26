import { createHmac } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"

import { config } from "../config/env"
import { ACCOUNTS_MODULE } from "../modules/accounts"
import type AccountsModuleService from "../modules/accounts/service"
import { now } from "./clock"
import { mailboxOf } from "./mailbox"

// The accounts that the operator closed (ADR 0215), as the rest of the store asks about them: which of a
// mailbox's still count for the payment limits, and whose orders still get their emails.

const accounts = (container: MedusaContainer) =>
  container.resolve<AccountsModuleService>(ACCOUNTS_MODULE)

/**
 * A mailbox as a closed account's row has it: hashed under the store's own key, so the row names nobody,
 * and a copy of the database can't be asked whose it is. The key is the one of the emailed codes. Under
 * another key the closed accounts count no more.
 */
function mailboxMark(email: string): string {
  if (config.phase !== "run") throw new Error("no key for a mailbox in the build phase")
  const what = `closed-account:${mailboxOf(email)}`
  return createHmac("sha256", config.otpHashSecret).update(what).digest("hex")
}

/** Writes down that these accounts of an email are closed, each once. */
export async function markClosed(
  container: MedusaContainer,
  customerIds: readonly string[],
  email: string
): Promise<void> {
  const closed = await closedAmong(container, customerIds)
  const rows = customerIds
    .filter((id) => !closed.has(id))
    .map((customer_id) => ({ customer_id, mailbox_mark: mailboxMark(email), closed_at: now() }))
  if (rows.length > 0) await accounts(container).createClosedAccounts(rows)
}

/** Which of these accounts were closed. */
export async function closedAmong(
  container: MedusaContainer,
  customerIds: readonly string[]
): Promise<ReadonlySet<string>> {
  if (customerIds.length === 0) return new Set()
  const closed = await accounts(container).listClosedAccounts(
    { customer_id: [...new Set(customerIds)] },
    { select: ["customer_id"] }
  )
  return new Set(closed.map(({ customer_id }) => customer_id))
}

/** The closed accounts whose email reached the mailbox of this one, and that may still hold something. */
export async function closedOfMailbox(
  container: MedusaContainer,
  email: string
): Promise<string[]> {
  const closed = await accounts(container).listClosedAccounts(
    { mailbox_mark: mailboxMark(email) },
    { select: ["customer_id"] }
  )
  return closed.map(({ customer_id }) => customer_id)
}

/** An order as the reads of its emails take it, with the account that placed it. */
type PlacedOrder = Readonly<{
  email?: string | null
  customer_id?: string | null
  customer?: Readonly<{
    email?: string | null
    first_name?: string | null
    has_account?: boolean | null
  }> | null
}>

/**
 * Orders as their emails go by them. An order of a closed account has no customer any more, so the email
 * that the order itself holds stands in its place, and greets nobody by name. That email is the account's
 * own, or what the operator put there (`keepOrderEmailsStep`). An order whose guest's record is gone has
 * nobody, as before.
 */
export async function withClosedAccounts<Order extends PlacedOrder>(
  container: MedusaContainer,
  orders: readonly Order[]
): Promise<Order[]> {
  const gone = orders.flatMap(({ customer, customer_id }) =>
    customer || !customer_id ? [] : [customer_id]
  )
  const closed = await closedAmong(container, gone)
  return orders.map((order) => {
    if (order.customer || !order.customer_id || !closed.has(order.customer_id)) return order
    return { ...order, customer: { email: order.email, first_name: null, has_account: true } }
  })
}
