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

/** Writes down that an account is closed, once. */
export async function markClosed(
  container: MedusaContainer,
  account: Readonly<{ id: string; email: string }>
): Promise<void> {
  if ((await closedAmong(container, [account.id])).has(account.id)) return
  await accounts(container).createClosedAccounts({
    customer_id: account.id,
    mailbox_mark: mailboxMark(account.email),
    closed_at: now(),
  })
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
